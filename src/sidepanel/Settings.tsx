import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ALL_SITES, webOrigin } from '../core/model.ts';
import type { SettingsPatch } from '../core/settings.ts';
import { Button, Fader, Segmented, Switch } from '../ui/components/controls.tsx';
import { useAllSites } from '../ui/components/feedback.tsx';
import { describeLook } from '../ui/components/playback.tsx';
import { Setting } from '../ui/components/setting.tsx';
import { PLAYBACK_KEYS } from '../ui/keys.ts';
import { useAlloy } from '../ui/store.ts';
import { SpeedSettings } from './SpeedSettings.tsx';

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="section">
      <div className="section-head">
        <h2>{title}</h2>
      </div>
      <ul className="rows">{children}</ul>
    </section>
  );
}

export function Settings() {
  const { settings, send } = useAlloy();
  const [confirming, setConfirming] = useState(false);
  const update = useCallback((patch: SettingsPatch) => void send('settings.update', patch), [send]);
  const setStart = useCallback((startVolume: number) => update({ startVolume }), [update]);
  return (
    <>
      <Group title="Playback">
        <Setting title="Skip length">
          <Segmented
            label="Skip length"
            value={settings.skipSeconds}
            options={([5, 10, 15, 30] as const).map((value) => ({ value, label: `${value} s` }))}
            onChange={(skipSeconds) => update({ skipSeconds })}
          />
        </Setting>
        <Setting
          title="Previous and next"
          detail="Adds track buttons on allowed sites that register previous or next controls. Sites can detect the script. Reload tabs after enabling it. Turning it off disables Alloy’s commands immediately. Reload to clear the script from open pages."
        >
          <Switch
            label="Previous and next"
            checked={settings.trackButtons}
            onChange={(trackButtons) => update({ trackButtons })}
          />
        </Setting>
        <Setting title="Starting volume" detail="Used when you turn on volume control for a tab.">
          <div className="level">
            <Fader label="Starting volume" value={settings.startVolume} onChange={setStart} />
          </div>
        </Setting>
      </Group>
      <SpeedSettings />
      <RememberedSites />
      <Group title="Sound">
        <Setting title="Fades" detail="How long mute, unmute and focus take in tabs under volume control.">
          <Segmented
            label="Fades"
            value={settings.fadeSeconds}
            options={[
              { value: 0.05, label: 'Quick' },
              { value: 0.3, label: 'Smooth' },
              { value: 1, label: 'Slow' },
            ]}
            onChange={(fadeSeconds) => update({ fadeSeconds })}
          />
        </Setting>
      </Group>
      <SiteAccess />
      <DownloadAccess />
      <Group title="Privacy">
        <Setting
          title="Show artwork"
          detail="Loads eligible HTTPS artwork from the media’s site without a referrer. That site can see the request."
        >
          <Switch
            label="Show artwork"
            checked={settings.loadArtwork}
            onChange={(loadArtwork) => update({ loadArtwork })}
          />
        </Setting>
        <Setting
          title="What Alloy keeps"
          detail="Your settings and sound profiles, on this computer. The list of saved files if you turned that on in Downloads, the sound, speed and picture of sites you asked it to remember, and your bookmarks. No playback history, no recordings, no tracking. The list of open media is cleared when Chrome closes."
        />
      </Group>
      <Shortcuts />
      <Group title="Appearance">
        <Setting title="Theme">
          <Segmented
            label="Theme"
            value={settings.theme}
            options={[
              { value: 'dark', label: 'Dark' },
              { value: 'light', label: 'Light' },
              { value: 'system', label: 'System' },
            ]}
            onChange={(theme) => update({ theme })}
          />
        </Setting>
      </Group>
      <Group title="About">
        <Setting title={`Alloy ${chrome.runtime.getManifest().version}`} detail="Early development build" />
        <Setting
          title="Reset settings"
          detail="Returns every setting to its default, including those in Downloads, and deletes a kept download list and remembered sites. Your sound profiles, bookmarks, site access and download access stay."
        >
          <Button
            onClick={() => {
              if (confirming) void send('settings.reset', {});
              setConfirming(!confirming);
            }}
          >
            {confirming ? 'Confirm reset' : 'Reset'}
          </Button>
        </Setting>
      </Group>
    </>
  );
}

const describePattern = (pattern: string) =>
  ALL_SITES.includes(pattern)
    ? `All ${pattern.split(':')[0]} sites`
    : pattern.replace(/^.*:\/\//, '').replace(/\/\*$/, '');

function SiteAccess() {
  const { state } = useAlloy();
  const { granted, request } = useAllSites();
  const [origin, setOrigin] = useState<string | null>(null);
  const sites = state?.siteAccess ?? [];
  useEffect(() => {
    void chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => setOrigin(webOrigin(tab?.url)));
  }, [state]);
  const pattern = origin && `${origin.replace(/:\d+$/, '')}/*`;
  return (
    <Group title="Site access">
      <Setting
        title={
          granted
            ? 'Allowed on all sites'
            : sites.length > 0
              ? 'Allowed on some sites'
              : 'Only where you open Alloy'
        }
        detail="Site access lets Alloy find and control players in tabs where you have not opened it. Volume control always needs a click in the tab."
      >
        {granted ? (
          <Button onClick={() => void chrome.permissions.remove({ origins: sites })}>Remove access</Button>
        ) : (
          <Button onClick={request}>Allow on all sites</Button>
        )}
      </Setting>
      {!granted && pattern && !sites.includes(pattern) && (
        <Setting title={describePattern(pattern)} detail="The site in the current tab">
          <Button onClick={() => void chrome.permissions.request({ origins: [pattern] }).catch(() => false)}>
            Allow
          </Button>
        </Setting>
      )}
      {!granted &&
        sites.map((s) => (
          <Setting key={s} title={describePattern(s)}>
            <Button onClick={() => void chrome.permissions.remove({ origins: [s] })}>Remove</Button>
          </Setting>
        ))}
    </Group>
  );
}

/** Shown once there is something to take back. The request itself is made where it is needed, in Downloads. */
function DownloadAccess() {
  const { state } = useAlloy();
  if (!state?.canDownload) return null;
  return (
    <Group title="Download access">
      <Setting title="Allowed" detail="Lets Alloy hand files to Chrome’s download manager.">
        <Button onClick={() => void chrome.permissions.remove({ permissions: ['downloads'] })}>
          Remove access
        </Button>
      </Setting>
    </Group>
  );
}

/** Sites with a speed or picture of their own. Shown once there is one to take back. */
function RememberedSites() {
  const { playback, send } = useAlloy();
  if (playback.sites.length === 0) return null;
  return (
    <Group title="Remembered playback">
      {playback.sites.map(({ origin, rate, look }) => {
        const host = new URL(origin).host;
        const parts = [rate !== null && `Speed ${rate}×`, look && describeLook(look)].filter(Boolean);
        return (
          <Setting key={origin} title={host} detail={parts.join('. ')}>
            <Button
              label={`Forget ${host}`}
              onClick={() => void send('playback.forget', { origin, part: null })}
            >
              Forget
            </Button>
          </Setting>
        );
      })}
    </Group>
  );
}

function Shortcuts() {
  const { settings, send } = useAlloy();
  const [commands, setCommands] = useState<chrome.commands.Command[]>([]);
  useEffect(() => {
    void chrome.commands.getAll().then(setCommands);
  }, []);
  return (
    <Group title="Keyboard shortcuts">
      <Setting
        title="Playback keys"
        detail="Single keys that work while the popup, Overview or the floating controls have the keyboard. The keys for pages are under Speed on videos."
      >
        <Switch
          label="Playback keys"
          checked={settings.playbackKeys}
          onChange={(playbackKeys) => void send('settings.update', { playbackKeys })}
        />
      </Setting>
      {settings.playbackKeys && (
        <li className="setting">
          <dl className="keys small">
            {PLAYBACK_KEYS.map(({ keys, does }) => (
              <div key={keys}>
                <dt>{does}</dt>
                <dd>
                  <kbd>{keys}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </li>
      )}
      {commands.map((c) => (
        <Setting key={c.name} title={c.name === '_execute_action' ? 'Open Alloy' : (c.description ?? '')}>
          {c.shortcut ? <kbd>{c.shortcut}</kbd> : <span className="small quiet">Not set</span>}
        </Setting>
      ))}
      <Setting title="Change shortcuts" detail="Chrome manages these for all extensions.">
        <Button onClick={() => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })}>
          Open in Chrome
        </Button>
      </Setting>
    </Group>
  );
}
