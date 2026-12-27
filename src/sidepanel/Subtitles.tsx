import { Captions, FileText } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { textExportCapability, trackCapability } from '../core/capabilities.ts';
import { baseName } from '../core/downloads.ts';
import { sameTarget, type MediaTarget } from '../core/model.ts';
import { listSources, nowPlaying, type Player, type Source } from '../core/sources.ts';
import {
  CAPTION_STYLE,
  DEFAULT_CAPTION_STYLE,
  exportText,
  isCueSet,
  isExport,
  parseText,
  roundOffset,
  shiftCues,
  srtLosses,
  TEXT_LIMITS,
  type CaptionStyle,
  type Cue,
  type ExportFormat,
  type TrackInfo,
} from '../core/timedtext.ts';
import { Button, Segmented, Switch } from '../ui/components/controls.tsx';
import { Empty, Notice, SiteAccessNotice } from '../ui/components/feedback.tsx';
import { Line, playerKey, Tray } from '../ui/components/playback.tsx';
import { Artwork, SourceButton } from '../ui/components/source.tsx';
import { Transcript } from '../ui/components/transcript.tsx';
import { count, ERROR_COPY } from '../ui/copy.ts';
import { readTextFile, saveFile } from '../ui/files.ts';
import { usePlaybackKeys } from '../ui/keys.ts';
import { useAlloy } from '../ui/store.ts';

/** Text the user opened. Lives in this view and goes with it. */
interface Doc {
  /** The media it was read from. Null for a file opened with no player. */
  target: MediaTarget | null;
  trackId: string;
  revision: string;
  cues: Cue[];
  dropped: number;
  name: string;
  /** The user's own file, which may be written back in any format. */
  own: boolean;
}

const languages = new Intl.DisplayNames([navigator.language, 'en'], { type: 'language', fallback: 'none' });
function languageName(tag: string | null): string | null {
  try {
    return tag === null ? null : (languages.of(tag) ?? tag);
  } catch {
    return tag;
  }
}
const KINDS: Record<TrackInfo['kind'], string> = {
  subtitles: 'Subtitles',
  captions: 'Captions',
  descriptions: 'Descriptions',
  chapters: 'Chapters',
  metadata: 'Page data',
};
const trackName = (t: TrackInfo, index: number) =>
  t.label ?? languageName(t.language) ?? `${KINDS[t.kind]} ${index + 1}`;

function trackDetail(t: TrackInfo): string {
  const language = languageName(t.language);
  return [
    t.origin === 'file' ? 'Your file' : KINDS[t.kind],
    language !== null && language !== t.label
      ? language
      : language === null && t.origin === 'page' && 'language not given',
    t.cues !== null && t.cues > 0 && count(t.cues, 'segment'),
    t.state === 'loading' && 'loading',
    t.showing && 'on screen',
  ]
    .filter(Boolean)
    .join(', ');
}

export function Subtitles() {
  const { state, send, ask } = useAlloy();
  const [chosen, setChosen] = useState<string | null>(null);
  const [stored, setDoc] = useState<Doc | null>(null);
  const [offset, setOffset] = useState(0);
  const [hidesSite, setHidesSite] = useState(true);
  const [message, setMessage] = useState('');
  const [opening, setOpening] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  /** Only the last request may fill the view. */
  const request = useRef(0);
  const sources = state ? listSources(state) : [];
  const all = sources.flatMap((source) => source.players.map((player) => ({ source, player })));
  const lead = nowPlaying(sources);
  const selected =
    all.find(({ player }) => playerKey(player) === chosen) ??
    // While text is open its player stays chosen, whatever starts to play elsewhere.
    all.find(({ player }) => stored?.target && sameTarget(player.target, stored.target)) ??
    all.find(({ source, player }) => source === lead && player === lead.players[0]) ??
    null;
  const player = selected?.player ?? null;
  const layer = player?.element.layer ?? null;
  const tracks = player?.element.textTracks.filter((t) => t.kind !== 'metadata') ?? [];
  // Text belongs to the media it was read from. When that or the track is gone, so is the text.
  const gone =
    stored?.target != null &&
    !all.some(({ player: p }) => stored.target && sameTarget(p.target, stored.target));
  const removed =
    stored?.target != null &&
    !gone &&
    player !== null &&
    sameTarget(player.target, stored.target) &&
    !tracks.some((t) => t.trackId === stored.trackId);
  const elsewhere = stored?.target != null && player !== null && !sameTarget(player.target, stored.target);
  const doc = gone || removed || elsewhere ? null : stored;
  const track = tracks.find((t) => t.trackId === doc?.trackId);
  const note = gone
    ? 'The player moved on to something else, so its transcript was closed.'
    : removed
      ? 'The site removed this track, so its transcript was closed.'
      : message;
  usePlaybackKeys(selected && player ? { ...selected.source, players: [player] } : null);

  const openTrack = async (p: Player, trackId: string, shift = 0) => {
    const mine = ++request.current;
    const track = p.element.textTracks.find((t) => t.trackId === trackId);
    if (!track) return;
    setOpening(trackId);
    setMessage('');
    const reply = await ask('text.open', { target: p.target, trackId });
    if (mine !== request.current) return;
    setOpening(null);
    if (!reply || !isCueSet(reply.value)) return;
    const { revision, cues, dropped } = reply.value;
    setOffset(shift);
    setDoc({
      target: p.target,
      trackId,
      revision,
      cues,
      dropped,
      name: trackName(track, p.element.textTracks.indexOf(track)),
      own: track.origin === 'file',
    });
  };

  // Captions that Alloy shows already say which track and shift this player has.
  const key = player ? playerKey(player) : null;
  const resume = useRef<() => void>(() => undefined);
  useEffect(() => {
    resume.current = () => {
      if (player && layer && !doc) void openTrack(player, layer.trackId, layer.offset);
    };
  });
  useEffect(() => resume.current(), [key]);

  // Live captions grow. Read them again when the browser holds more than is shown here.
  const held = track?.origin === 'page' ? track.cues : null;
  const stale = doc !== null && held !== null && held > 0 && held !== doc.cues.length + doc.dropped;
  const reread = useRef<() => void>(() => undefined);
  useEffect(() => {
    reread.current = () => {
      if (player && doc?.target) void openTrack(player, doc.trackId, offset);
    };
  });
  useEffect(() => {
    if (!stale) return;
    const timer = setTimeout(() => reread.current(), 1000);
    return () => clearTimeout(timer);
  }, [stale, held]);

  const openFile = async (file: File) => {
    const mine = ++request.current;
    setMessage('');
    const content = file.size <= TEXT_LIMITS.file ? await readTextFile(file) : null;
    if (mine !== request.current) return;
    if (content === null) {
      setMessage(ERROR_COPY[file.size > TEXT_LIMITS.file ? 'text-too-long' : 'text-encoding']);
      return;
    }
    const parsed = parseText(content);
    if (!parsed.ok) {
      setMessage(ERROR_COPY[parsed.code]);
      return;
    }
    const name = baseName(file.name.replace(/\.(vtt|srt)$/i, ''), 'Captions');
    const { cues, dropped } = parsed;
    const base = { cues, dropped, name, own: true };
    setOffset(0);
    if (!player) {
      setDoc({ ...base, target: null, trackId: '', revision: '' });
      return;
    }
    const reply = await ask('text.import', { target: player.target, name, cues });
    if (mine !== request.current) return;
    if (!reply || !isCueSet(reply.value)) return;
    const { trackId, revision } = reply.value;
    setDoc({ ...base, target: player.target, trackId, revision });
  };

  const show = (shift: number, hides: boolean) => {
    if (player && doc?.target)
      void send('text.show', {
        target: player.target,
        trackId: doc.trackId,
        offset: shift,
        hidesSite: hides,
      });
  };
  const shown = layer !== null && doc !== null && layer.trackId === doc.trackId;
  const shiftTo = (value: number) => {
    const next = roundOffset(value);
    setOffset(next);
    if (shown) show(next, layer.hidesSite);
  };

  const save = async (format: ExportFormat) => {
    if (!doc) return;
    setMessage('');
    let file: { name: string; text: string } | null = null;
    if (doc.own || !doc.target) {
      const cues = shiftCues(doc.cues, offset);
      if (cues.length === 0) setMessage(ERROR_COPY['text-empty']);
      else
        file = {
          name: `${baseName(doc.name, 'Captions')}.${format}`,
          text: exportText(cues, format, { title: doc.name, track: 'opened from a file', offset }),
        };
    } else {
      const { target, trackId, revision } = doc;
      const reply = await ask('text.export', { target, trackId, revision, format, offset });
      if (reply && isExport(reply.value)) file = reply.value;
    }
    if (!file) return;
    saveFile(file.name, file.text, format === 'vtt' ? 'text/vtt' : 'text/plain');
    setMessage(`Saved ${file.name}`);
  };

  const fileButton = (
    <>
      <Button icon={FileText} onClick={() => picker.current?.click()}>
        Open a file
      </Button>
      <input
        ref={picker}
        type="file"
        accept=".vtt,.srt,text/vtt,application/x-subrip"
        aria-label="Subtitle file"
        hidden
        onChange={(e) => {
          const [file] = e.currentTarget.files ?? [];
          e.currentTarget.value = '';
          if (file) void openFile(file);
        }}
      />
    </>
  );
  return (
    <>
      {selected && player ? (
        <div className="section">
          <div className="identity">
            <Artwork source={selected.source} />
            <div className="identity-text">
              <h2 className="clip" title={selected.source.title}>
                {selected.source.title}
              </h2>
              {selected.source.site && <p className="small quiet clip">{selected.source.site}</p>}
            </div>
            <SourceButton player={player} />
          </div>
          {all.length > 1 && <PlayerPicker all={all} value={playerKey(player)} onChange={setChosen} />}
        </div>
      ) : (
        !doc && (
          <Empty icon={Captions} title="No player found">
            Play something to read along with it. You can also open a WebVTT or SubRip file to search, shift
            or convert it.
          </Empty>
        )
      )}
      {player && (
        <TrackList
          tracks={tracks}
          open={doc?.target ? doc.trackId : null}
          opening={opening}
          onOpen={(id) => void openTrack(player, id)}
        />
      )}
      <div className="group">{fileButton}</div>
      <p role="status" className={note ? 'small' : 'visually-hidden'}>
        {note}
      </p>
      {doc && (
        <>
          {doc.dropped > 0 && (
            <Notice tone="info">
              <p>{`${count(doc.dropped, 'entry').replace(/entrys$/, 'entries')} without a usable time or text left out.`}</p>
            </Notice>
          )}
          <Transcript
            key={`${doc.trackId}:${doc.target ? sameKey(doc.target) : doc.name}`}
            cues={doc.cues}
            offset={offset}
            player={doc.target ? player : null}
            name={doc.name}
          />
          <div className="trays">
            {doc.target && player && (
              <ShowOnVideo
                player={player}
                shown={shown}
                hidesSite={hidesSite}
                onShow={(on) =>
                  on ? show(offset, hidesSite) : void send('text.hide', { target: player.target })
                }
                onHideSite={(hides) => {
                  setHidesSite(hides);
                  if (shown) show(offset, hides);
                }}
              />
            )}
            <Timing offset={offset} onChange={shiftTo} />
            <Look />
            <Tray name="save-text" title="Save as a file" value="">
              <SaveText
                cues={doc.cues}
                offset={offset}
                blocked={
                  doc.own || !doc.target || !selected || !player
                    ? null
                    : textExportCapability(player.element, selected.source.incognito).reason
                }
                own={doc.own}
                onSave={(format) => void save(format)}
              />
            </Tray>
          </div>
        </>
      )}
      <SiteAccessNotice />
    </>
  );
}

const sameKey = (t: MediaTarget) => `${t.tabId}:${t.documentId}:${t.mediaId}`;

function PlayerPicker({
  all,
  value,
  onChange,
}: {
  all: readonly { source: Source; player: Player }[];
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    <label className="picker small quiet">
      Player
      <select className="select" value={value} onChange={(e) => onChange(e.currentTarget.value)}>
        {all.map(({ source, player }) => {
          const place = source.players.indexOf(player);
          return (
            <option key={playerKey(player)} value={playerKey(player)}>
              {place > 0 ? `${source.title}, player ${place + 1}` : source.title}
            </option>
          );
        })}
      </select>
    </label>
  );
}

function TrackList({
  tracks,
  open,
  opening,
  onOpen,
}: {
  tracks: readonly TrackInfo[];
  open: string | null;
  opening: string | null;
  onOpen: (trackId: string) => void;
}) {
  if (tracks.length === 0)
    return (
      <Notice tone="info">
        <p>
          The browser has no text track for this player. If you see captions, the site draws them itself, and
          Alloy cannot read those. You can open a subtitle file of your own instead.
        </p>
      </Notice>
    );
  return (
    <section className="section">
      <div className="section-head">
        <h2>Tracks</h2>
      </div>
      <ul className="rows tracks">
        {tracks.map((t, i) => {
          const can = trackCapability(t);
          const name = trackName(t, i);
          return (
            <li className="row" key={t.trackId}>
              <div className="identity">
                <div className="identity-text">
                  <h3 className="clip" title={name} dir="auto">
                    {name}
                  </h3>
                  <p className="small quiet">{trackDetail(t)}</p>
                </div>
                {can.status === 'supported' &&
                  (open === t.trackId ? (
                    <span className="small state on">Open</span>
                  ) : (
                    <Button
                      label={`Open ${name}`}
                      disabledReason={opening === t.trackId ? 'Reading the track' : null}
                      onClick={() => onOpen(t.trackId)}
                    >
                      Open
                    </Button>
                  ))}
              </div>
              {can.reason && <p className="small quiet">{can.reason}.</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ShowOnVideo({
  player: { element },
  shown,
  hidesSite,
  onShow,
  onHideSite,
}: {
  player: Player;
  shown: boolean;
  hidesSite: boolean;
  onShow: (on: boolean) => void;
  onHideSite: (hides: boolean) => void;
}) {
  const showing = element.textTracks.some((t) => t.showing);
  const audio = element.kind === 'audio';
  return (
    <div className="tray plain">
      <Line
        title="Show on the video"
        detail={
          audio
            ? 'Captions need a video.'
            : shown
              ? `Alloy’s own captions.${element.pip === 'active' ? ' Picture-in-Picture does not show them.' : ''} If the site draws captions itself, turn those off in its player.`
              : 'Alloy draws them, with your timing and look.'
        }
      >
        <Switch label="Show on the video" checked={shown} disabled={audio} onChange={onShow} />
      </Line>
      {(showing || (shown && element.layer?.hidesSite)) && (
        <Line title="Hide the site’s captions meanwhile" detail="They come back when you turn this off.">
          <Switch label="Hide the site’s captions meanwhile" checked={hidesSite} onChange={onHideSite} />
        </Line>
      )}
    </div>
  );
}

const signed = (seconds: number) =>
  `${seconds > 0 ? '+' : seconds < 0 ? '−' : ''}${Number(Math.abs(seconds).toFixed(3))} s`;

function Timing({ offset, onChange }: { offset: number; onChange: (offset: number) => void }) {
  const [edit, setEdit] = useState<string | null>(null);
  const value = Number((edit ?? '').replace(',', '.').replace('−', '-'));
  const commit = () => {
    if (edit !== null && edit.trim() !== '' && Number.isFinite(value)) onChange(value);
    setEdit(null);
  };
  return (
    <Tray name="timing" title="Timing" value={offset === 0 ? 'Original' : signed(offset)}>
      <p className="small quiet">
        More than zero shows the text later, less than zero earlier. The site’s own track is not changed.
      </p>
      <div className="mark shift">
        <Button label="Half a second earlier" onClick={() => onChange(offset - 0.5)}>
          −0.5
        </Button>
        <Button label="A tenth of a second earlier" onClick={() => onChange(offset - 0.1)}>
          −0.1
        </Button>
        <input
          type="text"
          inputMode="decimal"
          className="number"
          aria-label="Shift in seconds"
          aria-invalid={edit !== null && !Number.isFinite(value)}
          value={edit ?? String(offset)}
          onChange={(e) => setEdit(e.currentTarget.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') setEdit(null);
          }}
        />
        <Button label="A tenth of a second later" onClick={() => onChange(offset + 0.1)}>
          +0.1
        </Button>
        <Button label="Half a second later" onClick={() => onChange(offset + 0.5)}>
          +0.5
        </Button>
      </div>
      <Button
        disabledReason={offset === 0 ? 'This is the original timing' : null}
        onClick={() => onChange(0)}
      >
        Reset timing
      </Button>
    </Tray>
  );
}

const SIZES = [
  { value: 0.75, label: 'Small' },
  { value: 1, label: 'Normal' },
  { value: 1.4, label: 'Large' },
  { value: 1.9, label: 'Largest' },
];
const WORDS: Record<string, string> = {
  white: 'White',
  yellow: 'Yellow',
  black: 'Black',
  solid: 'Solid',
  dim: 'Dimmed',
  none: 'None',
  bottom: 'Bottom',
  top: 'Top',
};
const named = <T extends string>(values: readonly T[]) =>
  values.map((value) => ({ value, label: WORDS[value] ?? value }));

function Look() {
  const { settings, send } = useAlloy();
  const { captions } = settings;
  const set = (change: Partial<CaptionStyle>) =>
    void send('settings.update', { captions: { ...captions, ...change } });
  const plain = JSON.stringify(captions) === JSON.stringify(DEFAULT_CAPTION_STYLE);
  return (
    <Tray name="look" title="Look" value={plain ? 'Standard' : 'Your own'}>
      <p className={`caption-preview ${captions.color} ${captions.background} ${captions.place}`} aria-hidden>
        <span style={{ fontSize: `${captions.size * 13}px` }}>This is how captions look</span>
      </p>
      <Line title="Size">
        <Segmented
          label="Caption size"
          options={SIZES}
          value={captions.size}
          onChange={(size) => set({ size })}
        />
      </Line>
      <Line title="Text">
        <Segmented
          label="Caption text color"
          options={named(CAPTION_STYLE.colors)}
          value={captions.color}
          onChange={(color) => set({ color })}
        />
      </Line>
      <Line title="Background">
        <Segmented
          label="Caption background"
          options={named(CAPTION_STYLE.backgrounds)}
          value={captions.background}
          onChange={(background) => set({ background })}
        />
      </Line>
      <Line title="Place">
        <Segmented
          label="Caption place"
          options={named(CAPTION_STYLE.places)}
          value={captions.place}
          onChange={(place) => set({ place })}
        />
      </Line>
      <Button
        disabledReason={plain ? 'This is the standard look' : null}
        onClick={() => set(DEFAULT_CAPTION_STYLE)}
      >
        Reset look
      </Button>
      <p className="small quiet">Applies to captions Alloy shows on a video, on every site.</p>
    </Tray>
  );
}

function SaveText({
  cues,
  offset,
  blocked,
  own,
  onSave,
}: {
  cues: readonly Cue[];
  offset: number;
  blocked: string | null;
  own: boolean;
  onSave: (format: ExportFormat) => void;
}) {
  if (blocked) return <p className="small quiet">{blocked}.</p>;
  const losses = srtLosses(cues);
  return (
    <>
      <div className="group">
        <Button label="Save as WebVTT" onClick={() => onSave('vtt')}>
          WebVTT
        </Button>
        <Button label="Save as SubRip" onClick={() => onSave('srt')}>
          SubRip (SRT)
        </Button>
        <Button label="Save the transcript as text" onClick={() => onSave('txt')}>
          Text
        </Button>
      </div>
      <p className="small quiet">
        {[
          !own && 'Written from the text the browser read, so not a copy of the site’s file.',
          losses.length > 0 && `SubRip cannot hold the ${losses.join(' or ')} of these captions.`,
          offset !== 0 && `Times are saved with your shift of ${signed(offset)}.`,
          !own && 'Save only what you own or are allowed to keep.',
        ]
          .filter(Boolean)
          .join(' ')}
      </p>
    </>
  );
}
