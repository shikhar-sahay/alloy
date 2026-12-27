import { Download, History, ListOrdered, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  HISTORY_DAYS,
  HISTORY_LIMIT,
  isActive,
  mimeOf,
  PARTS,
  safeName,
  sourceOf,
  type DownloadRecord,
} from '../core/downloads.ts';
import { Mp4Error, soundOf } from '../core/mp4.ts';
import { CATEGORIES, listResources, matches, type Category, type Resource } from '../core/resources.ts';
import { listSources } from '../core/sources.ts';
import { Button, IconButton, Segmented, Switch } from '../ui/components/controls.tsx';
import { DownloadRow, MediaRow, TextRow } from '../ui/components/download.tsx';
import { Empty, Notice, SiteAccessNotice } from '../ui/components/feedback.tsx';
import { Setting } from '../ui/components/setting.tsx';
import { count, ERROR_COPY } from '../ui/copy.ts';
import { saveFile } from '../ui/files.ts';
import { useAlloy } from '../ui/store.ts';
import { trackDetail, trackName } from '../ui/tracks.ts';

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

const CATEGORY: Record<Category, string> = {
  video: 'Video',
  audio: 'Audio',
  stream: 'Streaming media',
  text: 'Subtitles',
};
const FILTERS = { all: 'Everything', ready: 'Can be saved', tab: 'This tab' } as const;
type Page = 'detected' | 'queue' | 'history';

/** The tab in front in this window, which changes while the panel stays open. */
function useFrontTab(): number | null {
  const [tabId, setTabId] = useState<number | null>(null);
  useEffect(() => {
    const look = () =>
      void chrome.tabs
        .query({ active: true, currentWindow: true })
        .then(([tab]) => setTabId(tab?.id ?? null))
        .catch(() => undefined);
    look();
    chrome.tabs.onActivated.addListener(look);
    return () => chrome.tabs.onActivated.removeListener(look);
  }, []);
  return tabId;
}

function Detected({ resources }: { resources: Resource[] }) {
  const { state, send, refresh } = useAlloy();
  const [words, setWords] = useState('');
  const [only, setOnly] = useState<keyof typeof FILTERS>('all');
  const [round, setRound] = useState(0);
  const tabId = useFrontTab();
  const shown = resources.filter((r) =>
    matches(
      r,
      { words, only, tabId },
      r.category === 'text' ? `${trackName(r.track, r.index)} ${trackDetail(r.track)}` : '',
    ),
  );
  const files = resources.filter((r) => r.category !== 'text' && r.can.status === 'supported');
  /** Files on screen that nobody asked for yet. */
  const left = shown.flatMap((r) => {
    const file = r.category !== 'text' && r.can.status === 'supported' && r.player.element.saving.files[0];
    if (!file) return [];
    const source = sourceOf(r.player.target, file.fileId, 'whole');
    if (state?.downloads.some((d) => d.source === source && isActive(d))) return [];
    return [{ target: r.player.target, fileId: file.fileId, name: r.title, part: 'whole' as const }];
  });
  return (
    <>
      {files.length > 0 && !state?.canDownload && <PermissionNotice />}
      {resources.length > 0 && (
        <div className="finder">
          <input
            type="search"
            aria-label="Search detected media"
            placeholder="Search"
            value={words}
            onChange={(e) => setWords(e.currentTarget.value)}
          />
          <select
            className="select place"
            aria-label="Show"
            value={only}
            onChange={(e) => {
              const { value } = e.currentTarget;
              setOnly(value === 'ready' || value === 'tab' ? value : 'all');
            }}
          >
            {Object.entries(FILTERS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <IconButton
            icon={RefreshCw}
            label="Look again"
            tip="end"
            onClick={() => {
              refresh();
              setRound((r) => r + 1);
            }}
          />
        </div>
      )}
      <p role="status" className={shown.length < resources.length ? 'small quiet' : 'visually-hidden'}>
        {`${shown.length} of ${count(resources.length, 'item')}`}
      </p>
      {resources.length === 0 && (
        <Empty icon={Download} title="No media found" action={<Button onClick={refresh}>Look again</Button>}>
          Play something in a tab, and its files, streams and subtitles are listed here.
        </Empty>
      )}
      {CATEGORIES.map((category) => {
        const all = shown.filter((r) => r.category === category);
        if (all.length === 0) return null;
        return (
          <details key={category} className="category" open>
            <summary>
              <h2>{CATEGORY[category]}</h2>
              <span className="count number">{all.length}</span>
            </summary>
            <ul className="rows">
              {all.map((r) =>
                r.category === 'text' ? (
                  <TextRow key={r.key} resource={r} />
                ) : (
                  <MediaRow key={r.key} resource={r} round={round} />
                ),
              )}
            </ul>
          </details>
        );
      })}
      {left.length > 1 && state?.canDownload && (
        <div className="group">
          <Button
            onClick={() => {
              for (const wish of left) void send('download.start', wish);
            }}
          >
            {`Save all ${left.length} files`}
          </Button>
        </div>
      )}
      {files.length > 0 && (
        <p className="small quiet">
          Save only what you own or are allowed to keep. Alloy reads a file from its page without signing in,
          one at a time, up to 2 GB. Leave the tab open until it is saved.
        </p>
      )}
      <SiteAccessNotice />
      <SoundFromFile />
    </>
  );
}

/** For files on this computer, where no site is involved. Everything happens in this view. */
function SoundFromFile() {
  const picker = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const take = async (file: File) => {
    setMessage({ text: `Reading ${file.name}`, bad: false });
    try {
      const { head, ranges } = await soundOf(file);
      const parts = ranges.map(({ from, to }) => file.slice(from, to));
      const name = safeName(file.name, 'm4a');
      saveFile(name, new Blob([head, ...parts], { type: mimeOf('m4a') }), mimeOf('m4a'));
      setMessage({ text: `Saved ${name}`, bad: false });
    } catch (error) {
      setMessage({ text: ERROR_COPY[error instanceof Mp4Error ? error.problem : 'sound-layout'], bad: true });
    }
  };
  return (
    <section className="section" aria-label="Your own files">
      <div className="section-head">
        <h2>Your own files</h2>
      </div>
      <ul className="rows">
        <Setting
          title="Sound of a video file"
          detail="Takes the sound out of an MP4 or MOV file on this computer, as it is, into an M4A file. Nothing leaves this computer."
        >
          <Button onClick={() => picker.current?.click()}>Choose a file</Button>
        </Setting>
      </ul>
      <input
        ref={picker}
        type="file"
        accept=".mp4,.m4v,.mov,video/mp4,video/quicktime"
        aria-label="Video file"
        hidden
        onChange={(e) => {
          const [file] = e.currentTarget.files ?? [];
          e.currentTarget.value = '';
          if (file) void take(file);
        }}
      />
      <p
        role="status"
        className={message ? `small ${message.bad ? 'file-problem' : 'quiet'}` : 'visually-hidden'}
      >
        {message?.text}
      </p>
    </section>
  );
}

/** Tried in this session and not there. They stay with the queue, because they can be tried again from it. */
const isTrouble = (d: DownloadRecord) =>
  d.source !== null && ['interrupted', 'failed', 'unknown'].includes(d.status);

export function Downloads() {
  const { state, settings, send } = useAlloy();
  const [page, setPage] = useState<Page>('detected');
  const downloads = state?.downloads ?? [];
  useProgress(downloads.some((d) => isActive(d) && d.status !== 'queued'));
  const resources = listResources(state ? listSources(state) : []);
  /** Everything that could be asked for now, to know what can be tried again. */
  const offered = new Set(
    resources.flatMap((r) =>
      r.category !== 'text' && r.can.status === 'supported'
        ? r.player.element.saving.files.flatMap((f) =>
            PARTS.map((part) => sourceOf(r.player.target, f.fileId, part)),
          )
        : [],
    ),
  );
  const working = downloads.filter(isActive).reverse();
  const trouble = downloads.filter(isTrouble);
  const past = downloads.filter((d) => !isActive(d) && !isTrouble(d));
  const saved = past.filter((d) => d.status === 'completed').length;
  const canRetry = (d: DownloadRecord) =>
    !isActive(d) &&
    d.status !== 'completed' &&
    Boolean(state?.canDownload && d.source && offered.has(d.source));
  const rows = (records: readonly DownloadRecord[]) => (
    <ul className="rows">
      {records.map((d) => (
        <DownloadRow key={d.key} download={d} canRetry={canRetry(d)} />
      ))}
    </ul>
  );
  const forget = (records: readonly DownloadRecord[]) =>
    void send('download.clear', { keys: records.map((d) => d.key) });
  const label = (name: string, n: number) => (n > 0 ? `${name} ${n}` : name);
  return (
    <>
      <Segmented
        label="Downloads"
        value={page}
        options={[
          { value: 'detected', label: label('Detected', resources.length) },
          { value: 'queue', label: label('Queue', working.length + trouble.length) },
          { value: 'history', label: label('History', past.length) },
        ]}
        onChange={setPage}
      />
      <p role="status" className="visually-hidden">
        {saved > 0 && `${saved} saved`}
        {working.length > 1 && `. ${working.length} in the queue`}
      </p>
      {page === 'detected' && <Detected resources={resources} />}
      {page === 'queue' && (
        <>
          {working.length === 0 && trouble.length === 0 && (
            <Empty icon={ListOrdered} title="Nothing in the queue">
              Files you save wait here for their turn. They are read one at a time.
            </Empty>
          )}
          {working.length > 0 && (
            <section className="section" aria-label="In progress">
              <div className="section-head">
                <h2>In progress</h2>
              </div>
              {rows(working)}
              <p className="small quiet">
                Files that wait are read when their turn comes, so leave their tabs open. If Chrome stops
                Alloy meanwhile, they do not start by themselves.
              </p>
            </section>
          )}
          {trouble.length > 0 && (
            <section className="section" aria-label="Not saved">
              <div className="section-head">
                <h2>Not saved</h2>
                <Button label="Remove files that were not saved" onClick={() => forget(trouble)}>
                  Remove all
                </Button>
              </div>
              {rows(trouble)}
            </section>
          )}
          <ul className="rows">
            <Setting title="Ask where to save each file" detail="Otherwise files go where Chrome puts them.">
              <Switch
                label="Ask where to save each file"
                checked={settings.askWhere}
                onChange={(askWhere) => void send('settings.update', { askWhere })}
              />
            </Setting>
          </ul>
        </>
      )}
      {page === 'history' && (
        <>
          {past.length === 0 ? (
            <Empty icon={History} title="No downloads yet">
              Files saved with Alloy are listed here.
            </Empty>
          ) : (
            <section className="section" aria-label="Saved with Alloy">
              <div className="section-head">
                <h2>Saved with Alloy</h2>
                <Button onClick={() => forget(past)}>Clear list</Button>
              </div>
              {rows(past)}
              <p className="small quiet">
                Clearing removes Alloy’s entries only. Your files and Chrome’s own download list stay as they
                are.
              </p>
            </section>
          )}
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
          </ul>
        </>
      )}
    </>
  );
}
