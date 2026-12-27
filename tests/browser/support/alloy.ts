import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as base, chromium, expect, type BrowserContext, type Page } from '@playwright/test';
import type { AlloyState } from '../../../src/core/model.ts';
import { SITE } from '../../fixtures/server.ts';
import { DIST, run } from './desktop.ts';
import { DEBUG_PORT, Popup } from './popup.ts';
import { Speaker } from './speaker.ts';

export const KEYS = { popup: 'alt+shift+a', capture: 'alt+shift+c', pip: 'alt+shift+p' } as const;
/** Level of every fixture tone when nothing touches it. */
export const NORMAL = -20;
export const at = (volume: number) => NORMAL + 20 * Math.log10(volume);

export class Alloy {
  readonly context: BrowserContext;
  readonly id: string;
  private readonly audio: Speaker | null;
  readonly errors: string[] = [];
  /** Where Chrome puts files in this profile. */
  readonly folder: string;
  /** The unpacked extension this profile loaded. */
  readonly extension: string;
  /** The profile folder, for starting Chrome again. */
  readonly profile: string;
  private panelPage: Page | null = null;

  constructor(
    context: BrowserContext,
    id: string,
    speaker: Speaker | null,
    folder: string,
    extension: string,
  ) {
    this.folder = folder;
    this.extension = extension;
    this.profile = join(folder, '../profile');
    this.context = context;
    this.id = id;
    this.audio = speaker;
    context.on('page', (page) => this.collectErrors(page));
  }

  get speaker(): Speaker {
    if (!this.audio) throw new Error('Recorded audio requires the Linux browser harness');
    return this.audio;
  }

  private collectErrors(page: Page): void {
    page.on('pageerror', (e) => {
      if (page.url().startsWith('chrome-extension:')) this.errors.push(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error' && page.url().startsWith('chrome-extension:')) this.errors.push(m.text());
    });
  }

  url(page: 'popup' | 'sidepanel'): string {
    return `chrome-extension://${this.id}/${page}.html`;
  }

  async open(path: string, site = SITE): Promise<Page> {
    const page = await this.context.newPage();
    await page.goto(`${site}/${path}`);
    return page;
  }

  /** A looping tone, started with a real click as a person would. */
  async tone(hz: number, site = SITE): Promise<Page> {
    const page = await this.open(`tone.html?hz=${hz}`, site);
    await play(page);
    // Chrome can need a second to open the sound device, and the player stands still until then. This asks for a
    // running player only. What is heard is for the test to check.
    await page.waitForFunction(
      () => (document.querySelector('audio, video') as HTMLMediaElement).currentTime > 0.1,
    );
    return page;
  }

  /** The side panel's page in a window of its own, which leaves the tab under test in front. */
  async panel(view?: 'Overview' | 'Mixer' | 'Downloads' | 'Subtitles' | 'Settings'): Promise<Page> {
    if (!this.panelPage || this.panelPage.isClosed()) {
      const opened = this.context.waitForEvent('page');
      const helper = await this.context.newPage();
      await helper.goto(this.url('sidepanel'));
      await helper.evaluate(
        (url) => chrome.windows.create({ url, width: 460, height: 900, left: 900 }),
        this.url('sidepanel'),
      );
      await opened;
      await expect
        .poll(() => this.context.pages().filter((p) => p.url() === this.url('sidepanel')).length)
        .toBe(2);
      this.panelPage =
        this.context.pages().find((p) => p !== helper && p.url() === this.url('sidepanel')) ?? helper;
      await helper.close();
    }
    if (view) await this.panelPage.getByRole('button', { name: view, exact: true }).click();
    return this.panelPage;
  }

  /** A key press through the X server, which Chrome counts as the user invoking the extension. */
  async press(keys: string, page: Page): Promise<void> {
    await page.bringToFront();
    await page.waitForTimeout(350);
    run('xdotool', ['key', '--clearmodifiers', keys]);
  }

  async popup(page: Page): Promise<Popup> {
    await this.press(KEYS.popup, page);
    return Popup.find(this.url('popup'));
  }

  async capture(page: Page): Promise<void> {
    const before = await this.sessions();
    await this.press(KEYS.capture, page);
    await expect
      .poll(async () => (await this.sessions()).filter((s) => s.status === 'active').length)
      .toBe(before.length + 1);
  }

  async state(): Promise<AlloyState> {
    const page = await this.panel();
    const stored = await page.evaluate(() => chrome.storage.session.get('state'));
    return stored.state as AlloyState;
  }

  async sessions(): Promise<AlloyState['sessions']> {
    return (await this.state()).sessions;
  }

  async contexts(type: `${chrome.runtime.ContextType}`): Promise<number> {
    const page = await this.panel();
    return page.evaluate(
      (wanted) =>
        chrome.runtime
          .getContexts({})
          .then((all) => all.filter((c) => (c.contextType as string) === wanted).length),
      type,
    );
  }

  /** The finished files in the download folder, by name, with a hash of what is in them. */
  files(): Record<string, string> {
    return Object.fromEntries(
      readdirSync(this.folder)
        .filter((name) => !name.endsWith('.crdownload') && !name.startsWith('.'))
        .map((name) => [name, hash(join(this.folder, name))]),
    );
  }

  /** null means silent. */
  async hear(expected: Record<number, number | null>): Promise<void> {
    const tones = Object.keys(expected).map(Number);
    const heard = await this.speaker.levels(tones);
    tones.forEach((hz, i) => {
      const want = expected[hz] ?? null;
      const got = heard[i] ?? Number.NaN;
      if (want === null) expect(got, `${hz} Hz should be silent`).toBeLessThan(-60);
      else
        expect(
          Math.abs(got - want),
          `${hz} Hz at ${got.toFixed(1)} dBFS, expected ${want.toFixed(1)}`,
        ).toBeLessThan(0.8);
    });
  }

  /** Ends the service worker the way Chrome does when it is idle. */
  async stopWorker(): Promise<void> {
    const cdp = await this.context.newCDPSession(await this.panel());
    const { targetInfos } = await cdp.send('Target.getTargets');
    const worker = targetInfos.find((t) => t.type === 'service_worker' && t.url.includes(this.id));
    if (worker) await cdp.send('Target.closeTarget', { targetId: worker.targetId });
    await cdp.detach();
  }
}

export const hash = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

export const play = (page: Page) =>
  page
    .evaluate(() => 0)
    .then(async () => {
      await page.locator('h1').click();
      await page
        .locator('audio')
        .first()
        .evaluate((el: HTMLAudioElement) => el.play());
    });

interface Options {
  /** Loads a copy of the build that already holds site access, because Chrome's own prompt cannot be automated. */
  allSites: boolean;
  grantedSites: string[];
  /** The same for Chrome's download manager. permission.spec.ts answers the real prompt instead. */
  mayDownload: boolean;
}

/** Starts Chrome on a profile. Doing it twice with one profile is a browser restart. */
export const launch = (profile: string, extension: string) =>
  chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    executablePath: process.env.ALLOY_FIXTURE_CHROME,
    headless: false,
    viewport: null,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      `--remote-debugging-port=${DEBUG_PORT}`,
      '--window-size=860,900',
      '--window-position=0,0',
      '--proxy-server=direct://',
      ...(process.platform === 'win32' ? ['--mute-audio'] : []),
    ],
  });

export const test = base.extend<Options & { alloy: Alloy }>({
  allSites: [false, { option: true }],
  grantedSites: [[], { option: true }],
  mayDownload: [false, { option: true }],
  alloy: async ({ allSites, grantedSites, mayDownload }, provide) => {
    const dir = mkdtempSync(join(tmpdir(), 'alloy-'));
    const extension = join(dir, 'extension');
    cpSync(DIST, extension, { recursive: true });
    if (allSites || grantedSites.length || mayDownload) {
      const file = join(extension, 'manifest.json');
      const manifest = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
      if (allSites || grantedSites.length) {
        manifest.host_permissions = allSites ? manifest.optional_host_permissions : grantedSites;
        delete manifest.optional_host_permissions;
      }
      if (mayDownload) {
        manifest.permissions = [...(manifest.permissions as string[]), 'downloads'];
        delete manifest.optional_permissions;
      }
      writeFileSync(file, JSON.stringify(manifest));
    }
    const profile = join(dir, 'profile');
    const folder = join(dir, 'Downloads');
    mkdirSync(folder);
    mkdirSync(join(profile, 'Default'), { recursive: true });
    writeFileSync(
      join(profile, 'Default', 'Preferences'),
      JSON.stringify({ download: { default_directory: folder, prompt_for_download: false } }),
    );
    const context = await launch(profile, extension);
    const worker =
      context.serviceWorkers().find((w) => w.url().endsWith('/background.js')) ??
      (await context.waitForEvent('serviceworker'));
    const id = new URL(worker.url()).host;
    // Chrome does not assign suggested shortcuts to extensions loaded from the command line. This is what
    // chrome://extensions/shortcuts does when a person sets them.
    const settings = await context.newPage();
    await settings.goto('chrome://extensions/shortcuts');
    await settings.evaluate(async (extensionId) => {
      const api = (
        chrome as unknown as { developerPrivate: { updateExtensionCommand: (c: object) => Promise<void> } }
      ).developerPrivate;
      for (const [commandName, key] of [
        ['_execute_action', 'A'],
        ['toggle-capture', 'C'],
        ['toggle-pip', 'P'],
      ]) {
        await api.updateExtensionCommand({ extensionId, commandName, keybinding: `Alt+Shift+${key ?? ''}` });
      }
    }, id);
    await settings.close();
    // Playwright takes downloads over by default. This hands them back to Chrome, with its own names and folder.
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'default' });
    await page.close();
    const speaker =
      process.platform === 'linux' && (process.env.ALLOY_BROWSER_SUITE ?? 'linux') === 'linux'
        ? new Speaker()
        : null;
    const alloy = new Alloy(context, id, speaker, folder, extension);
    try {
      await provide(alloy);
    } finally {
      speaker?.close();
      await context.close();
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
    expect(alloy.errors, 'errors in extension pages').toEqual([]);
  },
});

export { expect };
