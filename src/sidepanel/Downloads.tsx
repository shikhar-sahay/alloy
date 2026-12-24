import { Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { HISTORY_DAYS, HISTORY_LIMIT, isActive } from '../core/downloads.ts';
import { listSources } from '../core/sources.ts';
import { Button, Switch } from '../ui/components/controls.tsx';
import { DownloadRow, FileRow } from '../ui/components/download.tsx';
import { Empty, Notice, SiteAccessNotice } from '../ui/components/feedback.tsx';
import { Setting } from '../ui/components/setting.tsx';
import { useAlloy } from '../ui/store.ts';

const PROGRESS_INTERVAL = 700;

/** Chrome announces the start and the end, but not the bytes between. Asks only while someone is looking. */
function useProgress(active: boolean): void {
  const { send } = useAlloy();
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void send('download.refresh', {});
    }, PROGRESS_INTERVAL);
    return () => clearInterval(timer);
  }, [active, send]);
}

function PermissionNotice() {
  const [declined, setDeclined] = useState(false);
  const request = () =>
    void chrome.permissions.request({ permissions: ['downloads'] }).then(
      (granted) => setDeclined(!granted),
      () => setDeclined(true),
    );
  return (
    <Notice tone="info">
      <p>
        Alloy hands files to Chrome’s download manager. Chrome asks you to allow that once. Alloy uses it only
        for files you save here, and does not read your other downloads.
      </p>
      <Button primary onClick={request}>
        Allow downloads
      </Button>
      <p role="status" className={declined ? 'small' : 'visually-hidden'}>
        {declined && 'Downloads are still off, and nothing was saved. You can allow them whenever you like.'}
      </p>
    </Notice>
  );
}

export function Downloads() {
  const { state, settings, send } = useAlloy();
  const downloads = state?.downloads ?? [];
  useProgress(downloads.some(isActive));
  const players = (state ? listSources(state) : []).flatMap((source) =>
    source.players.map((player, index) => ({ source, player, index })),
  );
  const ready = players.filter(({ player }) => player.can.save.status === 'supported');
  const blocked = players.filter(({ player }) => player.can.save.status !== 'supported');
  const finished = downloads.filter((d) => !isActive(d));
  const saved = finished.filter((d) => d.status === 'completed').length;
  return (
    <>
      {ready.length > 0 && !state?.canDownload && <PermissionNotice />}
      {ready.length > 0 ? (
        <section className="section">
          <div className="section-head">
            <h2>Ready to save</h2>
          </div>
          <ul className="rows">
            {ready.map(({ source, player, index }) => (
              <FileRow
                key={`${player.target.documentId}:${player.target.mediaId}`}
                source={source}
                player={player}
                index={index}
              />
            ))}
          </ul>
          <p className="small quiet">
            Save only what you own or are allowed to keep. Keep the media tab open while Alloy prepares the
            file. Direct files up to 64 MiB can be saved without signing in.
          </p>
        </section>
      ) : (
        <Empty icon={Download} title="Nothing to save here">
          Alloy can save a video when the page plays it from a single MP4 or WebM file. Streaming sites do
          not.
        </Empty>
      )}
      {blocked.length > 0 && (
        <details className="blocked">
          <summary>{`Why ${blocked.length === 1 ? 'one player' : `${blocked.length} players`} cannot be saved`}</summary>
          <ul className="rows">
            {blocked.map(({ source, player }) => (
              <li className="row" key={`${player.target.documentId}:${player.target.mediaId}`}>
                <h3 className="clip">{source.title}</h3>
                <p className="small quiet">{player.can.save.reason}.</p>
              </li>
            ))}
          </ul>
        </details>
      )}
      {ready.length === 0 && <SiteAccessNotice />}
      {downloads.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2>Saved with Alloy</h2>
            {finished.length > 0 && (
              <Button onClick={() => void send('download.clear', { key: null })}>Clear list</Button>
            )}
          </div>
          <ul className="rows">
            {downloads.map((d) => (
              <DownloadRow key={d.key} download={d} />
            ))}
          </ul>
          <p className="small quiet">
            Clearing removes Alloy’s entries only. Your files and Chrome’s own download list stay as they are.
          </p>
        </section>
      )}
      <p role="status" className="visually-hidden">
        {saved > 0 && `${saved} saved`}
      </p>
      <ul className="rows">
        <Setting
          title="Keep this list after Chrome closes"
          detail={
            settings.keepDownloads
              ? `File names, sizes and dates stay on this computer for ${HISTORY_DAYS} days, ${HISTORY_LIMIT} at most. Never the address or the site.`
              : 'Off: the list is cleared when Chrome closes.'
          }
        >
          <Switch
            label="Keep this list after Chrome closes"
            checked={settings.keepDownloads}
            onChange={(keepDownloads) => void send('settings.update', { keepDownloads })}
          />
        </Setting>
        <Setting title="Ask where to save each file" detail="Otherwise files go where Chrome puts them.">
          <Switch
            label="Ask where to save each file"
            checked={settings.askWhere}
            onChange={(askWhere) => void send('settings.update', { askWhere })}
          />
        </Setting>
      </ul>
    </>
  );
}
