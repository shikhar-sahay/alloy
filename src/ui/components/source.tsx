import {
  AudioLines,
  Clapperboard,
  Download,
  ExternalLink,
  Music,
  Pause,
  PanelTopOpen,
  PictureInPicture2,
  Play,
  Power,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PLAYBACK_RATE, type MediaAction } from '../../core/model.ts';
import {
  activity,
  isPlaying,
  positionAt,
  type Activity,
  type Player,
  type Source,
} from '../../core/sources.ts';
import { ERROR_COPY, formatPercent, formatTime } from '../copy.ts';
import { describeSound } from '../sound.ts';
import { useAlloy, useNow } from '../store.ts';
import { Button, Fader, IconButton, levelStyle } from './controls.tsx';
import { Notice } from './feedback.tsx';

const RATES = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 8, 16];
const playerKey = ({ target }: Player) => `${target.tabId}:${target.documentId}:${target.mediaId}`;

function useCommand(player: Player | undefined) {
  const { send } = useAlloy();
  const target = player?.target;
  return (action: MediaAction, value: number | null = null) =>
    target ? send('media.command', { target, action, value }) : Promise.resolve(false);
}

export function Artwork({ source, big = false }: { source: Source; big?: boolean }) {
  const { settings } = useAlloy();
  const [failed, setFailed] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const Icon =
    source.players.length === 0
      ? AudioLines
      : source.players[0]?.element.kind === 'video'
        ? Clapperboard
        : Music;
  const show = settings.loadArtwork && source.artwork !== null && source.artwork !== failed;
  return (
    <div className={big ? 'artwork big' : 'artwork'}>
      <Icon size={big ? 22 : 16} strokeWidth={1.75} aria-hidden />
      {show && (
        <img
          key={source.artwork}
          src={source.artwork ?? undefined}
          alt=""
          decoding="async"
          loading={big ? 'eager' : 'lazy'}
          referrerPolicy="no-referrer"
          data-loaded={loaded === source.artwork}
          onLoad={(event) => setLoaded(event.currentTarget.src)}
          onError={(event) => setFailed(event.currentTarget.src)}
        />
      )}
    </div>
  );
}

const ACTIVITY: Record<Activity, { label: string; tone: string }> = {
  playing: { label: 'Playing', tone: 'on' },
  loading: { label: 'Loading', tone: 'busy' },
  paused: { label: 'Paused', tone: 'quiet' },
  ended: { label: 'Ended', tone: 'quiet' },
  error: { label: 'Cannot play', tone: 'bad' },
  audible: { label: 'Tab audio', tone: 'on' },
  hidden: { label: 'Needs site access', tone: 'busy' },
};

/** What a source is doing, and what Alloy is doing to it. Every word comes from reported state. */
function ActivityState({ source, short = false }: { source: Source; short?: boolean }) {
  const { label, tone } = ACTIVITY[activity(source)];
  const extra = [
    source.muted && 'muted',
    !short &&
      source.session &&
      (source.session.status === 'active' ? 'volume control on' : 'starting volume control'),
  ].filter(Boolean);
  return <span className={`state ${tone}`}>{[label, ...extra].join(', ')}</span>;
}

const subtitle = (s: Source) =>
  s.site === null ? 'Alloy cannot see this tab yet' : s.artist ? `${s.artist}, ${s.site}` : s.site;

function Progress({ player, title }: { player: Player; title: string }) {
  const { element, can } = player;
  const now = useNow(isPlaying(element));
  const command = useCommand(player);
  const [draft, setDraft] = useState<number | null>(null);
  const pointer = useRef<number | null>(null);
  const pending = useRef(false);
  const latest = useRef<number | null>(null);
  const queued = useRef<number | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queued.current = null;
    };
  }, []);

  async function submit(value: number) {
    queued.current = value;
    if (pending.current) return;
    pending.current = true;
    while (mounted.current && queued.current !== null) {
      const next = queued.current;
      queued.current = null;
      await command('seek', next);
    }
    pending.current = false;
    if (mounted.current && pointer.current === null) setDraft(null);
  }

  const position = draft ?? positionAt(element, Math.max(now, element.at));
  const { duration } = element;
  const first = element.seekable[0];
  const last = element.seekable.at(-1);
  if (duration === null && (!first || !last)) {
    return (
      <p className="small quiet number">
        {element.ready ? `Live, ${formatTime(position)} played` : 'Length not known yet'}
      </p>
    );
  }
  const start = first?.start ?? 0;
  const end = last?.end ?? duration ?? start;
  const span = Math.max(end - start, 0.01);
  const value = Math.min(end, Math.max(start, position));
  return (
    <div className="progress number">
      <span aria-hidden>{formatTime(value)}</span>
      <input
        type="range"
        min={start}
        max={start + span}
        step={span >= 600 ? 1 : 0.1}
        value={value}
        style={levelStyle((value - start) / span)}
        aria-label={`Position in ${title}`}
        aria-valuetext={`${formatTime(value)} of ${formatTime(end)}`}
        title={can.seek.reason ?? undefined}
        disabled={can.seek.status !== 'supported'}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          pointer.current = event.pointerId;
          latest.current = null;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onChange={(event) => {
          const next = event.currentTarget.valueAsNumber;
          if (!Number.isFinite(next)) return;
          latest.current = next;
          setDraft(next);
          if (pointer.current === null) void submit(next);
        }}
        onPointerUp={(event) => {
          if (pointer.current !== event.pointerId) return;
          pointer.current = null;
          if (latest.current !== null) void submit(latest.current);
          else if (!pending.current) setDraft(null);
        }}
        onLostPointerCapture={(event) => {
          if (pointer.current !== event.pointerId) return;
          pointer.current = null;
          if (!pending.current) setDraft(null);
        }}
      />
      <span aria-hidden>{duration === null ? 'Live' : formatTime(end)}</span>
    </div>
  );
}

function PlayButton({
  player,
  title,
  large = false,
  tip = 'up',
}: {
  player: Player | undefined;
  title: string;
  large?: boolean;
  tip?: 'up' | 'end up' | 'start up';
}) {
  const command = useCommand(player);
  const playing = player !== undefined && isPlaying(player.element);
  const [pending, setPending] = useState(false);
  return (
    <IconButton
      icon={playing ? Pause : Play}
      large={large}
      tip={tip}
      label={`${playing ? 'Pause' : 'Play'} ${title}`}
      disabledReason={
        pending
          ? 'Waiting for the player'
          : player
            ? player.can[playing ? 'pause' : 'play'].reason
            : 'This tab has no player Alloy can control'
      }
      onClick={() => {
        setPending(true);
        void command(playing ? 'pause' : 'play').finally(() => setPending(false));
      }}
    />
  );
}

function SpeedControl({ player }: { player: Player }) {
  const command = useCommand(player);
  const { element, can } = player;
  const [edit, setEdit] = useState<string | null>(null);
  const [requested, setRequested] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const disabled = can.rate.status !== 'supported' || pending;
  const apply = (value: number) => {
    setRequested(value);
    setEdit(null);
    setPending(true);
    void command('rate', value).finally(() => setPending(false));
  };
  return (
    <details className="speed-controls">
      <summary className="number" aria-label={`Playback speed, ${element.rate}×`}>
        Speed <strong>{element.rate}×</strong>
      </summary>
      <form
        className="speed-form"
        onSubmit={(event) => {
          event.preventDefault();
          apply(Number(edit ?? element.rate));
        }}
      >
        <label>
          Speed multiplier
          <input
            type="number"
            min={PLAYBACK_RATE.min}
            max={PLAYBACK_RATE.max}
            step="0.01"
            required
            value={edit ?? element.rate}
            disabled={disabled}
            onChange={(event) => setEdit(event.currentTarget.value)}
          />
        </label>
        <button className="button" type="submit" disabled={disabled}>
          Apply
        </button>
        <select
          className="select"
          aria-label="Speed preset"
          value=""
          disabled={disabled}
          onChange={(event) => apply(Number(event.currentTarget.value))}
        >
          <option value="" disabled>
            Presets
          </option>
          {RATES.map((rate) => (
            <option key={rate} value={rate}>
              {rate}×
            </option>
          ))}
        </select>
        <button className="button" type="button" disabled={disabled} onClick={() => apply(1)}>
          Reset to 1×
        </button>
      </form>
      <p className="small quiet" role="status">
        {pending
          ? `Applying ${requested}×`
          : requested !== null && requested !== element.rate
            ? `Requested ${requested}×. Player reports ${element.rate}×.`
            : (can.rate.reason ??
              (element.rate < 0.25 || element.rate > 4
                ? 'The browser or site may mute audio at this speed.'
                : 'Available speeds depend on the player.'))}
      </p>
    </details>
  );
}

/** Everyday playback for one source: what it is, where it is, and the controls it supports. */
export function PlayerCard({ source, onSave }: { source: Source; onSave: () => void }) {
  const { settings, send } = useAlloy();
  const player = source.players[0];
  const command = useCommand(player);
  const [changing, setChanging] = useState(false);
  if (!player) return null;
  const { element, can, tracks } = player;
  // Shown only while the site itself offers a track command, so a missing button is the honest answer.
  const hasTracks = settings.trackButtons && (tracks.previous || tracks.next);
  const trackReason = (offered: boolean) =>
    changing ? 'Waiting for the site' : offered ? null : 'The site does not offer this right now';
  const changeTrack = (action: 'previous' | 'next') => {
    setChanging(true);
    void command(action).finally(() => setChanging(false));
  };
  const pipActive = element.pip === 'active';
  return (
    <section className="player" aria-label="Now playing">
      <div className="identity">
        <Artwork source={source} big />
        <div className="identity-text">
          <span className="small">
            <ActivityState source={source} />
          </span>
          <h2 title={source.title}>{source.title}</h2>
          <p className="quiet clip">{subtitle(source)}</p>
        </div>
        <IconButton
          icon={ExternalLink}
          label="Go to tab"
          tip="end"
          onClick={() => void send('tab.focus', { tabId: source.tabId })}
        />
      </div>
      <Progress key={`progress:${playerKey(player)}`} player={player} title={source.title} />
      <div className="transport">
        <div>
          {can.save.status === 'supported' && (
            <IconButton icon={Download} label="Save this video" tip="start up" onClick={onSave} />
          )}
        </div>
        <div>
          {hasTracks && (
            <IconButton
              icon={SkipBack}
              label="Previous track"
              disabledReason={trackReason(tracks.previous)}
              onClick={() => changeTrack('previous')}
            />
          )}
          <IconButton
            icon={RotateCcw}
            label={`Back ${settings.skipSeconds} seconds`}
            disabledReason={can.seek.reason}
            onClick={() => void command('skip', -settings.skipSeconds)}
          />
          <PlayButton key={playerKey(player)} player={player} title={source.title} large />
          <IconButton
            icon={RotateCw}
            label={`Forward ${settings.skipSeconds} seconds`}
            disabledReason={can.seek.reason}
            onClick={() => void command('skip', settings.skipSeconds)}
          />
          {hasTracks && (
            <IconButton
              icon={SkipForward}
              label="Next track"
              disabledReason={trackReason(tracks.next)}
              onClick={() => changeTrack('next')}
            />
          )}
        </div>
        <div>
          <IconButton
            icon={PictureInPicture2}
            label={pipActive ? 'Close Picture-in-Picture' : 'Open Picture-in-Picture'}
            tip="end up"
            disabledReason={can.pip.reason}
            onClick={() => void command('pip')}
          />
        </div>
      </div>
      <SpeedControl key={`speed:${playerKey(player)}`} player={player} />
    </section>
  );
}

export function MuteButton({ source, tip = 'start up' }: { source: Source; tip?: 'start up' | 'end up' }) {
  const { send } = useAlloy();
  return (
    <IconButton
      icon={source.muted ? VolumeX : Volume2}
      label={`Mute ${source.title}`}
      tip={tip}
      pressed={source.muted}
      onClick={() => void send('tab.mute', { tabId: source.tabId, muted: !source.muted })}
    />
  );
}

export function CaptureState({ source, brief = false }: { source: Source; brief?: boolean }) {
  const { state, library } = useAlloy();
  if (!source.session) return null;
  const { status, duck, processing } = source.session;
  if (status !== 'active') return <span className="state busy">Starting</span>;
  const focus =
    state?.focus === source.tabId ? 'In focus' : duck < 1 ? `At ${formatPercent(duck)} for focus` : '';
  // In the Mixer, the line below already says what the sound is set to.
  const sound = brief ? '' : describeSound(processing, library.profiles);
  const words = [focus, sound].filter(Boolean).join(', ') || 'Volume control on';
  return <span className="state on">{words}</span>;
}

interface VolumeRowProps {
  source: Source;
  /** Chrome allows capture only where Alloy was opened. In the popup, that is known in advance. */
  reachable: boolean;
}

/** A tab as a mixer channel: mute always, a level once the user turns volume control on. */
export function VolumeRow({ source, reachable }: VolumeRowProps) {
  const { send } = useAlloy();
  const { tabId, session, title } = source;
  const setVolume = useCallback(
    (volume: number) => void send('tab.volume', { tabId, volume }),
    [send, tabId],
  );
  const blocked = source.notice === 'activation-required' || !reachable;
  return (
    <li className="row">
      <div className="identity">
        <MuteButton source={source} />
        <Artwork source={source} />
        <div className="identity-text">
          <h3 className="clip" title={title}>
            {title}
          </h3>
          <p className="small quiet clip">{session ? <CaptureState source={source} /> : subtitle(source)}</p>
        </div>
        {session ? (
          <IconButton
            icon={Power}
            label={`Stop volume control for ${title}`}
            tip="end up"
            onClick={() => void send('capture.stop', { tabId })}
          />
        ) : blocked ? (
          <Button onClick={() => void send('tab.focus', { tabId })}>Go to tab</Button>
        ) : (
          <Button primary onClick={() => void send('capture.start', { tabId })}>
            Control volume
          </Button>
        )}
      </div>
      {session && (
        <div className="level">
          <Fader
            label={`Volume of ${title}`}
            value={session.volume}
            muted={session.muted}
            disabled={session.status !== 'active'}
            onChange={setVolume}
          />
        </div>
      )}
      <div role="status" className={source.notice ? undefined : 'visually-hidden'}>
        {source.notice && (
          <Notice tone="warn">
            <p className="small">{ERROR_COPY[source.notice]}</p>
          </Notice>
        )}
      </div>
    </li>
  );
}

interface SourceRowProps {
  source: Source;
  onSelect: () => void;
}

/** A tab as something to play, with any further players it holds. */
export function SourceRow({ source, onSelect }: SourceRowProps) {
  const { send } = useAlloy();
  const { title, players, tabId } = source;
  return (
    <li className="row">
      <div className="identity">
        <Artwork source={source} />
        <div className="identity-text">
          <h3 className="clip" title={title}>
            {title}
          </h3>
          <p className="small quiet meta">
            <ActivityState source={source} short />
            {source.session ? (
              <span className="row-site">Volume control on</span>
            ) : (
              source.site && <span className="row-site">{source.site}</span>
            )}
          </p>
        </div>
        <div className="row-actions">
          <PlayButton player={players[0]} title={title} tip="end up" />
          <MuteButton source={source} tip="end up" />
          {players.length > 0 ? (
            <IconButton
              icon={PanelTopOpen}
              label={`Show controls for ${title}`}
              tip="end up"
              onClick={onSelect}
            />
          ) : (
            <IconButton
              icon={ExternalLink}
              label={`Go to ${title}`}
              tip="end up"
              onClick={() => void send('tab.focus', { tabId })}
            />
          )}
        </div>
      </div>
    </li>
  );
}

/** Every player in a tab, for pages that hold more than one. */
export function PlayerList({ source }: { source: Source }) {
  if (source.players.length < 2) return null;
  return (
    <details className="players">
      <summary>{source.players.length} players in this tab</summary>
      <ul>
        {source.players.map((p, i) => {
          const name = `${p.element.kind === 'video' ? 'Video' : 'Audio'} ${i + 1}`;
          return (
            <li key={`${p.target.documentId}${p.target.mediaId}`}>
              <PlayButton player={p} title={name} tip="start up" />
              <span className="clip">{name}</span>
              <span className="small quiet number">
                {p.element.duration === null ? 'Live' : formatTime(p.element.duration)}
              </span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
