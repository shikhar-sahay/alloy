import {
  AudioLines,
  Clapperboard,
  ExternalLink,
  Music,
  Pause,
  PanelTopOpen,
  PictureInPicture2,
  Play,
  Power,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useState } from 'react';
import type { MediaAction } from '../../core/model.ts';
import { isPlaying, positionAt, type Player, type Source } from '../../core/sources.ts';
import { ERROR_COPY, formatTime } from '../copy.ts';
import { useAlloy, useDraft, useNow } from '../store.ts';
import { Button, Fader, IconButton, levelStyle } from './controls.tsx';
import { Notice } from './feedback.tsx';

const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

function useCommand(player: Player | undefined) {
  const { send } = useAlloy();
  return useCallback(
    (action: MediaAction, value: number | null = null) => {
      if (player) void send('media.command', { target: player.target, action, value });
    },
    [player, send],
  );
}

function Artwork({ source, big = false }: { source: Source; big?: boolean }) {
  const { settings } = useAlloy();
  const [failed, setFailed] = useState<string | null>(null);
  const Icon =
    source.players.length === 0
      ? AudioLines
      : source.players[0]?.element.kind === 'video'
        ? Clapperboard
        : Music;
  const show = settings.loadArtwork && source.artwork !== null && source.artwork !== failed;
  return (
    <div className={big ? 'artwork big' : 'artwork'}>
      {show ? (
        <img
          src={source.artwork ?? ''}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailed(source.artwork)}
        />
      ) : (
        <Icon size={big ? 20 : 16} strokeWidth={1.75} aria-hidden />
      )}
    </div>
  );
}

const subtitle = (s: Source) =>
  s.site === null ? 'Alloy cannot see this tab yet' : s.artist ? `${s.artist}, ${s.site}` : s.site;

function Progress({ player, title }: { player: Player; title: string }) {
  const { element, can } = player;
  const now = useNow(isPlaying(element));
  const command = useCommand(player);
  const seek = useCallback((value: number) => command('seek', value), [command]);
  const [position, setPosition] = useDraft(positionAt(element, Math.max(now, element.at)), seek);
  const { duration } = element;
  if (duration === null) {
    return (
      <p className="small quiet number">
        {element.ready ? `Live, ${formatTime(position)} played` : 'Length not known yet'}
      </p>
    );
  }
  return (
    <div className="progress number">
      <span aria-hidden>{formatTime(position)}</span>
      <input
        type="range"
        min={0}
        max={Math.max(duration, 0.1)}
        step={duration >= 60 ? 1 : 0.5}
        value={position}
        style={levelStyle(duration > 0 ? position / duration : 0)}
        aria-label={`Position in ${title}`}
        aria-valuetext={`${formatTime(position)} of ${formatTime(duration)}`}
        disabled={can.seek.status !== 'supported'}
        onChange={(e) => setPosition(e.target.valueAsNumber)}
      />
      <span aria-hidden>{formatTime(duration)}</span>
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
  return (
    <IconButton
      icon={playing ? Pause : Play}
      large={large}
      tip={tip}
      label={`${playing ? 'Pause' : 'Play'} ${title}`}
      disabledReason={player ? player.can.play.reason : 'This tab has no player Alloy can control'}
      onClick={() => command(playing ? 'pause' : 'play')}
    />
  );
}

/** Everyday playback for one source: what it is, where it is, and the controls it supports. */
export function PlayerCard({ source }: { source: Source }) {
  const { settings, send } = useAlloy();
  const player = source.players[0];
  const command = useCommand(player);
  if (!player) return null;
  const { element, can } = player;
  const pipActive = element.pip === 'active';
  const rates = RATES.includes(element.rate) ? RATES : [...RATES, element.rate].sort((a, b) => a - b);
  return (
    <section className="player" aria-label="Now playing">
      <div className="identity">
        <Artwork source={source} big />
        <div className="identity-text">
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
      <Progress
        key={`${player.target.documentId}${player.target.mediaId}`}
        player={player}
        title={source.title}
      />
      <div className="transport">
        <div>
          <select
            className="select"
            aria-label="Playback speed"
            value={element.rate}
            disabled={can.rate.status !== 'supported'}
            onChange={(e) => command('rate', Number(e.target.value))}
          >
            {rates.map((r) => (
              <option key={r} value={r}>
                {r}×
              </option>
            ))}
          </select>
        </div>
        <div>
          <IconButton
            icon={RotateCcw}
            label={`Back ${settings.skipSeconds} seconds`}
            disabledReason={can.seek.reason}
            onClick={() => command('skip', -settings.skipSeconds)}
          />
          <PlayButton player={player} title={source.title} large />
          <IconButton
            icon={RotateCw}
            label={`Forward ${settings.skipSeconds} seconds`}
            disabledReason={can.seek.reason}
            onClick={() => command('skip', settings.skipSeconds)}
          />
        </div>
        <div>
          <IconButton
            icon={PictureInPicture2}
            label={pipActive ? 'Close Picture-in-Picture' : 'Open Picture-in-Picture'}
            tip="end up"
            disabledReason={can.pip.reason}
            onClick={() => command('pip')}
          />
        </div>
      </div>
    </section>
  );
}

function MuteButton({ source, tip = 'start up' }: { source: Source; tip?: 'start up' | 'end up' }) {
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

function CaptureState({ source }: { source: Source }) {
  if (!source.session) return null;
  return source.session.status === 'active' ? (
    <span className="state on">Volume control on</span>
  ) : (
    <span className="state busy">Starting</span>
  );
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
          <p className="small quiet clip">
            {source.session ? <CaptureState source={source} /> : subtitle(source)}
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
