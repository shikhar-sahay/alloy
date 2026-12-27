import { AudioLines, PanelRight, Settings2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { listSources, nowPlaying } from '../core/sources.ts';
import { Brand } from '../ui/components/brand.tsx';
import { Button, IconButton } from '../ui/components/controls.tsx';
import {
  Broken,
  Empty,
  ErrorBanner,
  Loading,
  SiteAccessNotice,
  useAllSites,
} from '../ui/components/feedback.tsx';
import { GroupBar } from '../ui/components/group.tsx';
import { SoundCard } from '../ui/components/level.tsx';
import { PlayerCard, SourceRow, VolumeRow } from '../ui/components/source.tsx';
import { usePlaybackKeys } from '../ui/keys.ts';
import { openPanel, type View } from '../ui/navigation.ts';
import { useAlloy } from '../ui/store.ts';

function useActiveTab(): chrome.tabs.Tab | null {
  const [tab, setTab] = useState<chrome.tabs.Tab | null>(null);
  useEffect(() => {
    void chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => setTab(t ?? null));
  }, []);
  return tab;
}

export function Popup() {
  const { state, ready, broken } = useAlloy();
  const tab = useActiveTab();
  const open = (view: View) => {
    // Chrome opens the panel only while the click is being handled, so nothing may be awaited first.
    if (tab) void openPanel(tab.windowId, view).then(() => window.close());
  };
  return (
    <>
      <header className="header">
        <Brand />
        <IconButton icon={PanelRight} label="Open side panel" tip="end" onClick={() => open('overview')} />
        <IconButton icon={Settings2} label="Settings" tip="end" onClick={() => open('settings')} />
      </header>
      <main>
        <ErrorBanner />
        {broken ? (
          <Broken />
        ) : ready && state ? (
          <Content
            activeTabId={tab?.id ?? -1}
            onSave={() => open('downloads')}
            onMix={() => open('mixer')}
            onText={() => open('subtitles')}
          />
        ) : (
          <Loading />
        )}
      </main>
    </>
  );
}

interface ContentProps {
  activeTabId: number;
  onSave: () => void;
  onMix: () => void;
  onText: () => void;
}

function Content({ activeTabId, onSave, onMix, onText }: ContentProps) {
  const { state } = useAlloy();
  const { granted, request } = useAllSites();
  const sources = state ? listSources(state) : [];
  const [selected, setSelected] = useState<number | null>(null);
  const chosen = sources.find((s) => s.tabId === selected);
  // One tab at a time: its player, if it has one Alloy can see, and its sound.
  const main =
    chosen ??
    sources.find((s) => s.tabId === activeTabId && s.players.length > 0) ??
    nowPlaying(sources) ??
    sources.find((s) => s.tabId === activeTabId) ??
    sources[0];
  const playing = main && main.players.length > 0 ? main : undefined;
  const others = sources.filter((s) => s !== main);
  const mixed = others.filter((s) => s.session !== null);
  usePlaybackKeys(playing);
  if (sources.length === 0) {
    return (
      <Empty
        icon={AudioLines}
        title="No media found"
        action={!granted && <Button onClick={request}>Allow on all sites</Button>}
      >
        {granted
          ? 'Play something in any tab and it will show up here.'
          : 'Nothing is playing in this tab. Allow site access to find media in your other tabs too.'}
      </Empty>
    );
  }
  return (
    <div className="stack">
      {playing && <PlayerCard source={playing} onSave={onSave} onText={onText} />}
      {main && (
        <SoundCard key={main.tabId} source={main} reachable={main.tabId === activeTabId} onMix={onMix} />
      )}
      <GroupBar />
      {others.length > 0 && (
        <section className="section" aria-label="Other media sources">
          <div className="section-head">
            <h2>Other media sources</h2>
          </div>
          <ul className="rows">
            {others.map((source) => (
              <SourceRow key={source.tabId} source={source} onSelect={() => setSelected(source.tabId)} />
            ))}
          </ul>
        </section>
      )}
      {mixed.length > 0 && (
        <section className="section" aria-label="Volume in other tabs">
          <div className="section-head">
            <h2>Volume in other tabs</h2>
          </div>
          <ul className="rows">
            {mixed.map((s) => (
              <VolumeRow key={s.tabId} source={s} reachable={s.tabId === activeTabId} />
            ))}
          </ul>
        </section>
      )}
      {sources.some((s) => s.can.discovery.status === 'permission-required') && <SiteAccessNotice />}
    </div>
  );
}
