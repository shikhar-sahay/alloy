import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ALL_SITES, webOrigin } from '../core/model.ts';
import type { SettingsPatch } from '../core/settings.ts';
import { Button, Fader, Segmented, Switch } from '../ui/components/controls.tsx';
import { useAllSites } from '../ui/components/feedback.tsx';
import { useAlloy } from '../ui/store.ts';

function Setting({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  return (
    <li className="setting">
      <div className="setting-text">
        <h3>{title}</h3>
        {detail && <p>{detail}</p>}
      </div>
      {children}
    </li>
  );
}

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
        <Setting title="Starting volume" detail="Used when you turn on volume control for a tab.">
          <div className="level">
            <Fader label="Starting volume" value={settings.startVolume} onChange={setStart} />
          </div>
        </Setting>
      </Group>
      <SiteAccess />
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
          detail="Only the settings on this page, on this computer. No history, no recordings, no tracking. The list of open media is cleared when Chrome closes."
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
          detail="Returns everything on this page to its default, except site access."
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

function Shortcuts() {
  const [commands, setCommands] = useState<chrome.commands.Command[]>([]);
  useEffect(() => {
    void chrome.commands.getAll().then(setCommands);
  }, []);
  return (
    <Group title="Keyboard shortcuts">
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
