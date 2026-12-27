import { AudioLines } from 'lucide-react';
import { useState } from 'react';
import { listSources, nowPlaying } from '../core/sources.ts';
import { Empty, SiteAccessNotice, useAllSites } from '../ui/components/feedback.tsx';
import { GroupBar } from '../ui/components/group.tsx';
import { SoundCard } from '../ui/components/level.tsx';
import { Bookmarks } from '../ui/components/playback.tsx';
import { PlayerCard, PlayerList, SourceRow } from '../ui/components/source.tsx';
import { usePlaybackKeys } from '../ui/keys.ts';
import { useAlloy } from '../ui/store.ts';

interface OverviewProps {
  onSave: () => void;
  onText: () => void;
  onMix: () => void;
}

export function Overview({ onSave, onText, onMix }: OverviewProps) {
  const { state } = useAlloy();
  const { granted } = useAllSites();
  const [selected, setSelected] = useState<number | null>(null);
  const sources = state ? listSources(state) : [];
  const current = sources.find((s) => s.tabId === selected && s.players.length > 0) ?? nowPlaying(sources);
  const others = sources.filter((s) => s !== current);
  usePlaybackKeys(current);
  return (
    <>
      {sources.length === 0 && (
        <Empty icon={AudioLines} title="No media found">
          {granted
            ? 'Play something in any tab and it will show up here.'
            : 'Play something, then click the Alloy icon in that tab.'}
        </Empty>
      )}
      {current && (
        <div className="section">
          <PlayerCard source={current} onSave={onSave} onText={onText} />
          <PlayerList source={current} />
          <SoundCard key={current.tabId} source={current} reachable onMix={onMix} />
        </div>
      )}
      <GroupBar choose />
      {others.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2>{current ? 'Also open' : 'Making sound'}</h2>
          </div>
          <ul className="rows">
            {others.map((s) => (
              <SourceRow key={s.tabId} source={s} onSelect={() => setSelected(s.tabId)} />
            ))}
          </ul>
        </section>
      )}
      <Bookmarks />
      <SiteAccessNotice />
    </>
  );
}
