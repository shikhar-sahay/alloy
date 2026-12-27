// Entry point of the service worker. It wires Chrome events to the coordinators and keeps no state itself.
// Listeners must be registered synchronously, or Chrome will not wake the worker for them.
import { AlloyError } from '../core/errors.ts';
import { serve } from '../core/messaging.ts';
import { webOrigin } from '../core/model.ts';
import type { SiteSound } from '../core/sound.ts';
import { nowPlaying, listSources } from '../core/sources.ts';
import { followBadges, showCaptureBadge } from './badge.ts';
import { CaptureCoordinator } from './capture.ts';
import { DownloadCoordinator } from './downloads.ts';
import { FileDesk } from './files.ts';
import { FocusCoordinator } from './focus.ts';
import { FloatingWindow } from './floating.ts';
import { GroupCoordinator } from './groups.ts';
import { OffscreenPage } from './offscreen.ts';
import { PlaybackCoordinator } from './playback.ts';
import { Preferences } from './preferences.ts';
import { StateStore } from './store.ts';
import { TabRegistry } from './tabs.ts';
import { TextCoordinator } from './text.ts';

const store = new StateStore();
const preferences = new Preferences();
const tabs = new TabRegistry(store);
const page = new OffscreenPage(store);
const capture = new CaptureCoordinator(store, preferences, page);
const focus = new FocusCoordinator(store, preferences, capture);
const groups = new GroupCoordinator(store, tabs, capture);
const files = new FileDesk(page, store);
const downloads = new DownloadCoordinator(store, tabs, preferences, files);
const playback = new PlaybackCoordinator(store, tabs, preferences);
const texts = new TextCoordinator(store, tabs, preferences);
const floating = new FloatingWindow();
downloads.listen();

/** For work nobody is waiting on. The outcome is already visible in the shared state. */
const inBackground = (work: Promise<unknown>) => void work.catch(() => undefined);

async function refresh(): Promise<void> {
  await capture.reconcile();
  await tabs.refresh();
  await downloads.refresh();
}

/**
 * Asks Chrome, not Alloy's own record, and refuses unless every answer is there and right: the tab is open, is
 * not Incognito, and still shows the site that was put under volume control. Runs directly before the write.
 */
async function siteToKeep(tabId: number): Promise<SiteSound> {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab) throw new AlloyError('site-changed', 'The tab is closed');
  // Anything but a clear no counts as Incognito.
  if ((tab.incognito as unknown) !== false) throw new AlloyError('incognito-site');
  const session = await store.session(tabId);
  if (session?.status !== 'active') throw new AlloyError('not-captured');
  const { origin, volume, processing } = session;
  if (webOrigin(tab.url) !== origin) throw new AlloyError('site-changed', 'The tab shows another site');
  return { origin, volume, processing };
}

const syncScripts = () => tabs.syncScripts(async () => (await preferences.read()).trackButtons);

tabs.onReady = (targets) => inBackground(playback.welcome(targets));

store.onChange = (state, before) => {
  inBackground(followBadges(state, before));
  inBackground(focus.changed(state));
};

serve('worker', {
  'state.refresh': refresh,
  'capture.start': ({ tabId }) => capture.start(tabId),
  'capture.stop': ({ tabId }) => capture.stop(tabId),
  'tab.volume': ({ tabId, volume }) => capture.setVolume(tabId, volume),
  'tab.sound': ({ tabId, change }) => capture.setSound(tabId, change),
  'focus.set': ({ tabId }) => focus.set(tabId),
  'profile.save': ({ id, name, tone }) => preferences.saveProfile(id, name, tone),
  'profile.delete': ({ id }) => preferences.deleteProfile(id),
  'profile.import': ({ profiles }) => preferences.importProfiles(profiles),
  'site.save': ({ tabId }) => preferences.saveSite(() => siteToKeep(tabId)),
  'site.forget': ({ origin }) => preferences.forgetSite(origin),
  'tab.mute': ({ tabId, muted }) => groups.muteOne(tabId, muted),
  'tab.focus': ({ tabId }) => tabs.focus(tabId),
  'media.command': async ({ target, action, value }) => {
    if ((action === 'previous' || action === 'next') && !(await preferences.read()).trackButtons)
      throw new AlloyError('unsupported');
    if (action === 'seek-exact' && value !== null) await tabs.navigate(target, value);
    else await tabs.command(target, action, value);
  },
  'media.range': async ({ target, range }) => {
    await tabs.adjust(target, { action: 'range', range });
  },
  'media.look': async ({ target, look }) => {
    await tabs.adjust(target, { action: 'look', look });
  },
  'media.source': async ({ target }) => {
    await tabs.focus(target.tabId);
    await tabs.adjust(target, { action: 'reveal' });
  },
  'playback.keep': ({ target, part }) => playback.keep(target, part),
  'playback.forget': ({ origin, part }) => preferences.forgetPlayback(origin, part),
  'bookmark.preview': ({ target }) => playback.preview(target),
  'bookmark.add': ({ target, address }) => playback.bookmark(target, address),
  'bookmark.select': ({ operation, target }) => playback.select(operation, target),
  'bookmark.open': ({ id }) => playback.open(id),
  'bookmark.delete': ({ id }) => playback.delete(id),
  'floating.open': ({ tabId }) => floating.open(tabId),
  'text.open': ({ target, trackId }) => texts.open(target, trackId),
  'text.import': ({ target, name, cues }) => texts.import(target, name, cues),
  'text.show': ({ target, trackId, offset, hidesSite }) => texts.show(target, trackId, offset, hidesSite),
  'text.hide': ({ target }) => texts.hide(target),
  'text.export': ({ target, trackId, revision, format, offset }) =>
    texts.export(target, trackId, revision, format, offset),
  'group.playback': ({ action, targets }) => groups.playback(action, targets),
  'group.mute': ({ tabIds, muted }) => groups.mute(tabIds, muted),
  'download.start': (wish) => downloads.start(wish),
  'download.facts': ({ target, fileId }) => tabs.fileFacts(target, fileId),
  'media.picture': ({ target }) => tabs.picture(target),
  'download.retry': ({ key }) => downloads.retry(key),
  'download.refresh': () => downloads.refresh(),
  'download.cancel': ({ key }) => downloads.cancel(key),
  'download.show': ({ key }) => downloads.show(key),
  'download.clear': ({ keys }) => downloads.clear(keys),
  'settings.update': async (patch) => {
    const settings = await preferences.update(patch);
    if (patch.masterVolume !== undefined || patch.masterSound || patch.fadeSeconds !== undefined)
      await capture.setMix(settings);
    if (patch.captions) await texts.restyle(settings.captions);
    if (patch.duckLevel !== undefined) await focus.follow();
    if (patch.trackButtons !== undefined) await syncScripts();
    if (patch.keepDownloads !== undefined) await downloads.retentionChanged();
  },
  'settings.reset': async () => {
    const settings = await preferences.reset();
    await texts.restyle(settings.captions);
    await capture.setMix(settings);
    await focus.follow();
    await syncScripts();
    await downloads.retentionChanged();
  },
  'agent.report': (report, sender) => tabs.report(report, sender),
  'agent.corner': async ({ corner }) => {
    const { speedOverlay } = await preferences.read();
    await preferences.update({ speedOverlay: { ...speedOverlay, corner } });
  },
  // The audio page has already let go. What it still holds decides, so late news cannot end a new session.
  'audio.ended': () => capture.reconcile(),
  'file.arrived': ({ key, code }) => files.settle(key, code),
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (tab?.id !== undefined) inBackground(runCommand(command, tab.id));
});

async function runCommand(command: string, tabId: number): Promise<void> {
  // The key press granted access to this tab, so look at it first.
  await refresh();
  if (command === 'toggle-capture') {
    const active = (await store.session(tabId)) !== undefined;
    await (active ? capture.stop(tabId) : capture.start(tabId));
  }
  if (command === 'toggle-pip') {
    const player = nowPlaying(listSources(await store.read()).filter((s) => s.tabId === tabId))?.players.find(
      (p) => p.can.pip.status === 'supported',
    );
    if (player) await tabs.command(player.target, 'pip', null);
  }
}

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  inBackground(
    (async () => {
      // First, because it is the only change here with a privacy consequence.
      if (change.status ?? change.url) {
        await capture.leaveIfMoved(tabId);
        await showCaptureBadge(tabId, (await store.session(tabId)) !== undefined);
      }
      if (change.mutedInfo && change.mutedInfo.reason !== 'capture') {
        // First, so that trouble with the audio page cannot leave the group owning a mute the user changed.
        if (!change.mutedInfo.muted || change.mutedInfo.extensionId !== chrome.runtime.id)
          await groups.release(tabId);
        await capture.mutedInBrowser(tabId);
      }
      await tabs.changed(tabId, change, tab);
      if (change.status === 'loading') await tabs.prune(tabId);
      if (change.status === 'complete' && tab.url) await tabs.scan(tabId);
    })(),
  );
});

chrome.tabs.onRemoved.addListener((tabId) => {
  inBackground(capture.tabClosed(tabId));
  inBackground(tabs.removed(tabId));
});

// Also fires when the audio page dies, which wakes the worker so the views stop showing a dead session.
chrome.tabCapture.onStatusChanged.addListener(({ status }) => {
  if (status === 'stopped' || status === 'error') inBackground(capture.reconcile());
});

const accessChanged = () => {
  downloads.listen();
  inBackground(syncScripts().then(refresh));
};
chrome.permissions.onAdded.addListener(accessChanged);
chrome.permissions.onRemoved.addListener(() => {
  inBackground(
    (async () => {
      const known = (await store.read()).tabs.filter((t) => t.frames.length > 0);
      downloads.listen();
      await syncScripts();
      await refresh();
      // Scripts that run in a page outlive the permission that put them there. Have them undo their changes.
      const now = (await store.read()).tabs;
      const lost = known.filter((k) => !now.some((t) => t.tabId === k.tabId && t.origin === k.origin));
      await Promise.all(lost.map((t) => tabs.release(t.tabId)));
    })(),
  );
});
chrome.runtime.onInstalled.addListener(() => {
  inBackground(files.sweep());
  inBackground(preferences.migratePlayback());
  accessChanged();
});
chrome.runtime.onStartup.addListener(() => {
  inBackground(files.sweep());
  accessChanged();
});
