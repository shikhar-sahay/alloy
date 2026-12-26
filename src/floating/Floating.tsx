import { AppWindow } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { listSources } from '../core/sources.ts';
import { Button, Fader } from '../ui/components/controls.tsx';
import { Broken, Empty, ErrorBanner, Loading } from '../ui/components/feedback.tsx';
import { FloatingPlayer, MuteButton } from '../ui/components/source.tsx';
import { playerKey } from '../ui/components/playback.tsx';
import { usePlaybackKeys } from '../ui/keys.ts';
import { useAlloy } from '../ui/store.ts';

/** Whether the tab this window belongs to is still open. */
function useTabOpen(tabId: number): boolean {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    let current = true;
    void chrome.tabs.get(tabId).then(
      () => undefined,
      () => current && setOpen(false),
    );
    const onRemoved = (removed: number) => {
      if (removed === tabId) setOpen(false);
    };
    chrome.tabs.onRemoved.addListener(onRemoved);
    return () => {
      current = false;
      chrome.tabs.onRemoved.removeListener(onRemoved);
    };
  }, [tabId]);
  return open;
}

/**
 * Controls for one tab in a window of their own. The video stays where it is, and so does its sound: this
 * window shows and changes the same state as every other view, and closing it changes nothing.
 */
export function Floating({ tabId }: { tabId: number }) {
  const { state, ready, broken, send } = useAlloy();
  const open = useTabOpen(tabId);
  const source = state ? listSources(state).find((s) => s.tabId === tabId) : undefined;
  usePlaybackKeys(open ? source : null);
  const setVolume = useCallback(
    (volume: number) => void send('tab.volume', { tabId, volume }),
    [send, tabId],
  );
  if (broken) return <Broken />;
  if (!open)
    return (
      <main>
        <Empty
          icon={AppWindow}
          title="This tab was closed"
          action={<Button onClick={() => window.close()}>Close controls</Button>}
        >
          There is nothing left to control here.
        </Empty>
      </main>
    );
  if (!ready || !state) return <Loading />;
  return (
    <main>
      <ErrorBanner />
      {source && source.players.length > 0 ? (
        <>
          <p className="small quiet">Controls follow the current player in this tab.</p>
          <FloatingPlayer key={source.players[0] ? playerKey(source.players[0]) : tabId} source={source} />
          <div className="level">
            <MuteButton source={source} />
            {source.session ? (
              <Fader
                label={`Volume of ${source.title}`}
                value={source.session.volume}
                muted={source.session.muted}
                disabled={source.session.status !== 'active'}
                onChange={setVolume}
              />
            ) : (
              <span className="small quiet">Turn on volume control in the popup to set a level here.</span>
            )}
          </div>
        </>
      ) : (
        <Empty
          icon={AppWindow}
          title="No player in this tab"
          action={<Button onClick={() => void send('tab.focus', { tabId })}>Go to tab</Button>}
        >
          The page has moved on. Controls come back when it plays something Alloy may see.
        </Empty>
      )}
    </main>
  );
}
