import {
  Bookmark,
  BookmarkCheck,
  FlipHorizontal2,
  RotateCwSquare,
  StepBack,
  StepForward,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { PLAYBACK_RATE, sameTarget, type MediaAction } from '../../core/model.ts';
import {
  isPlain,
  LOOK,
  MAX_SPEEDS,
  MIN_RANGE,
  PLAIN,
  roundRate,
  ROTATIONS,
  sameLook,
  type Look,
  type ProfilePart,
  type RepeatRange,
} from '../../core/playback.ts';
import { isPlaying, listSources, positionAt, type Player, type Source } from '../../core/sources.ts';
import { count, ERROR_COPY, formatMoment, formatPercent, formatTime, parseMoment } from '../copy.ts';
import { useAlloy, useDraft, useNow } from '../store.ts';
import { Button, CenterFader, IconButton, Switch } from './controls.tsx';

const RATES = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 8, 16];

export const playerKey = ({ target }: Player) => `${target.tabId}:${target.documentId}:${target.mediaId}`;

export function useCommand(player: Player | undefined) {
  const { send } = useAlloy();
  const target = player?.target;
  return (action: MediaAction, value: number | null = null) =>
    target ? send('media.command', { target, action, value }) : Promise.resolve(false);
}

/** One line that says what is set and opens the controls behind it. */
export function Tray({
  title,
  value,
  label,
  name,
  children,
}: {
  title: string;
  value: string;
  /** A fuller name for assistive technology. */
  label?: string;
  name: string;
  children: ReactNode;
}) {
  return (
    <details className={`tray ${name}`}>
      <summary className="number" aria-label={label}>
        {title} <strong>{value}</strong>
      </summary>
      {children}
    </details>
  );
}

export function Line({
  title,
  detail,
  children,
}: {
  title: string;
  detail?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="line">
      <div>
        <span>{title}</span>
        {detail && <p className="small quiet">{detail}</p>}
      </div>
      {children}
    </div>
  );
}

/** Keeps what is set now for the site, says when the two differ, and forgets it again. */
function Remember({
  source,
  player,
  part,
  kept,
  same,
  blocked,
}: {
  source: Source;
  player: Player;
  part: ProfilePart;
  /** What is remembered, in words. Null if nothing is. */
  kept: string | null;
  same: boolean;
  blocked?: string | null;
}) {
  const { send } = useAlloy();
  if (source.origin === null || source.incognito) return null;
  const { origin, site } = source;
  const keep = () => void send('playback.keep', { target: player.target, part });
  const what = part === 'speed' ? 'speed' : 'picture';
  return (
    <Line
      title={`Remember for ${site ?? ''}`}
      detail={
        kept === null
          ? (blocked ?? `Turn on to start its players with this ${what}.`)
          : same
            ? `Its players start with ${kept}.`
            : `Its players start with ${kept}, not with this.`
      }
    >
      {kept !== null && !same && !blocked && (
        <Button label={`Update the remembered ${what}`} onClick={keep}>
          Update
        </Button>
      )}
      {(kept !== null || !blocked) && (
        <Switch
          label={`Remember this ${what} for ${site ?? ''}`}
          checked={kept !== null}
          onChange={(on) => (on ? keep() : void send('playback.forget', { origin, part }))}
        />
      )}
    </Line>
  );
}

/** The speed alone, for a small window. Always shows what the player reports. */
export function SpeedSelect({ player }: { player: Player }) {
  const { settings } = useAlloy();
  const command = useCommand(player);
  const rate = roundRate(player.element.rate);
  return (
    <select
      className="select"
      aria-label="Speed"
      value={rate}
      disabled={player.can.rate.status !== 'supported'}
      onChange={(event) => void command('rate', Number(event.currentTarget.value))}
    >
      {[...new Set([...RATES, ...settings.speeds, rate])]
        .sort((a, b) => a - b)
        .map((r) => (
          <option key={r} value={r}>
            {r}×
          </option>
        ))}
    </select>
  );
}

export function SpeedControl({ source, player }: { source: Source; player: Player }) {
  const { settings, playback, send } = useAlloy();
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
  const rate = roundRate(element.rate);
  const { speeds } = settings;
  const own = speeds.includes(rate);
  const setSpeeds = (next: number[]) => void send('settings.update', { speeds: next });
  const valid = rate >= PLAYBACK_RATE.min && rate <= PLAYBACK_RATE.max;
  const site = playback.sites.find((s) => s.origin === source.origin);
  return (
    <Tray name="speed-controls" title="Speed" value={`${rate}×`} label={`Playback speed, ${rate}×`}>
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
            value={edit ?? rate}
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
          {[...new Set([...RATES, ...speeds])]
            .sort((a, b) => a - b)
            .map((r) => (
              <option key={r} value={r}>
                {r}×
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
      <Line title="Keep pitch" detail="Voices sound natural at other speeds.">
        <Switch
          label="Keep pitch"
          checked={element.pitch}
          onChange={(on) => void command('pitch', on ? 1 : 0)}
        />
      </Line>
      <Remember
        source={source}
        player={player}
        part="speed"
        kept={site?.rate != null ? `${site.rate}×${site.pitch === false ? ' and changed pitch' : ''}` : null}
        same={site?.rate === rate && site.pitch === element.pitch}
      />
      {valid && (own || !RATES.includes(rate)) && (
        <Line title={`${rate}× ${own ? 'is in' : 'is not in'} your presets`}>
          {own ? (
            <Button onClick={() => setSpeeds(speeds.filter((s) => s !== rate))}>Remove</Button>
          ) : (
            <Button
              disabledReason={speeds.length >= MAX_SPEEDS ? 'The list is full. Remove one first' : null}
              onClick={() => setSpeeds([...speeds, rate])}
            >
              Add
            </Button>
          )}
        </Line>
      )}
    </Tray>
  );
}

/** A time that can be typed, or moved in tenths of a second. */
function MarkField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  const [edit, setEdit] = useState<string | null>(null);
  const parsed = edit === null ? value : parseMoment(edit);
  const commit = () => {
    if (edit !== null && parsed !== null) onChange(parsed);
    setEdit(null);
  };
  return (
    <div className="mark">
      <span aria-hidden>{label}</span>
      <Button label={`${label} 0.1 seconds earlier`} onClick={() => onChange(Math.max(0, value - 0.1))}>
        −
      </Button>
      <input
        type="text"
        inputMode="decimal"
        className="number"
        aria-label={`${label} time`}
        aria-invalid={parsed === null}
        value={edit ?? formatMoment(value)}
        onChange={(e) => setEdit(e.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape' && edit !== null) {
            e.preventDefault();
            setEdit(null);
          }
        }}
      />
      <Button label={`${label} 0.1 seconds later`} onClick={() => onChange(value + 0.1)}>
        +
      </Button>
    </div>
  );
}

function describeRepeat({ element: { range, loop } }: Player): string {
  if (range?.on && range.end !== null)
    return `Repeats ${formatMoment(range.start)} to ${formatMoment(range.end)}`;
  return loop ? 'Repeats all' : '';
}

export function TimelineControl({ player }: { player: Player }) {
  const { send } = useAlloy();
  const command = useCommand(player);
  const { element, can, target } = player;
  const { range } = element;
  const [stepping, setStepping] = useState(false);
  const now = useNow(isPlaying(element));
  const setRange = (next: RepeatRange | null) => void send('media.range', { target, range: next });
  const step = (direction: 1 | -1) => {
    setStepping(true);
    void command('frame', direction).finally(() => setStepping(false));
  };
  const stepReason = stepping ? 'Finding the frame' : can.frame.reason;
  return (
    <Tray name="timeline-controls" title="Timeline" value={describeRepeat(player)}>
      {element.kind === 'video' && (
        <Line
          title="Frame by frame"
          detail={
            can.frame.reason ??
            (element.step === 'exact'
              ? `Exactly one frame, at ${formatMoment(element.time, 3)}.`
              : element.step === 'approximate'
                ? 'About one frame. Chrome did not say which one it shows.'
                : 'Pauses, then moves by one frame.')
          }
        >
          <IconButton
            icon={StepBack}
            label="Previous frame"
            tip="end up"
            disabledReason={stepReason}
            onClick={() => step(-1)}
          />
          <IconButton
            icon={StepForward}
            label="Next frame"
            tip="end up"
            disabledReason={stepReason}
            onClick={() => step(1)}
          />
        </Line>
      )}
      <Line title="Repeat all" detail={can.loop.reason ?? undefined}>
        <Switch
          label="Repeat all"
          checked={element.loop}
          disabled={can.loop.status !== 'supported'}
          onChange={(on) => void command('loop', on ? 1 : 0)}
        />
      </Line>
      <Line
        title="Repeat a part"
        detail={
          can.range.reason ??
          (range === null
            ? 'Set a start and an end while it plays.'
            : range.end === null
              ? 'Now set the end, half a second later or more.'
              : undefined)
        }
      >
        {range?.end != null && (
          <Switch label="Repeat a part" checked={range.on} onChange={(on) => setRange({ ...range, on })} />
        )}
      </Line>
      <div className="group">
        <Button disabledReason={can.range.reason} onClick={() => void command('mark-start')}>
          Set start
        </Button>
        <Button
          disabledReason={
            can.range.reason ??
            // The page checks again, where the player really is.
            (range !== null && positionAt(element, now) - range.start < MIN_RANGE
              ? 'The end has to come half a second after the start'
              : null)
          }
          onClick={() => void command('mark-end')}
        >
          Set end
        </Button>
        {range && <Button onClick={() => setRange(null)}>Clear</Button>}
      </div>
      {range && (
        <div className="marks">
          <MarkField label="Start" value={range.start} onChange={(start) => setRange({ ...range, start })} />
          {range.end !== null && (
            <MarkField label="End" value={range.end} onChange={(end) => setRange({ ...range, end })} />
          )}
        </div>
      )}
    </Tray>
  );
}

export function describeLook(look: Look | null): string {
  if (!look || isPlain(look)) return 'Original';
  return [
    look.brightness !== 1 && `brightness ${formatPercent(look.brightness)}`,
    look.contrast !== 1 && `contrast ${formatPercent(look.contrast)}`,
    look.saturation !== 1 && `color ${formatPercent(look.saturation)}`,
    look.rotation !== 0 && `turned ${look.rotation}°`,
    look.mirror && 'mirrored',
  ]
    .filter((x) => x !== false)
    .join(', ')
    .replace(/^./, (c) => c.toUpperCase());
}

const LEVELS = [
  ['brightness', 'Brightness'],
  ['contrast', 'Contrast'],
  ['saturation', 'Color'],
] as const;

export function PictureControl({ source, player }: { source: Source; player: Player }) {
  const { playback, send } = useAlloy();
  const { element, can, target } = player;
  const { tabId, documentId, mediaId } = target;
  const commit = useCallback(
    (next: Look) => void send('media.look', { target: { tabId, documentId, mediaId }, look: next }),
    [send, tabId, documentId, mediaId],
  );
  const [look, setLook] = useDraft<Look>(element.look ?? PLAIN, commit);
  if (element.kind !== 'video') return null;
  const site = playback.sites.find((s) => s.origin === source.origin);
  const blocked = can.look.reason;
  return (
    <Tray name="picture-controls" title="Picture" value={describeLook(look)}>
      {blocked ? (
        <p className="small quiet">{blocked}.</p>
      ) : (
        <>
          {LEVELS.map(([key, label]) => (
            <CenterFader
              key={key}
              label={label}
              value={Math.round((look[key] - 1) * 100) / 100}
              reach={LOOK[key].max - 1}
              step={0.05}
              describe={(v) => formatPercent(1 + v)}
              onChange={(v) => setLook({ ...look, [key]: Math.round((1 + v) * 100) / 100 })}
            />
          ))}
          <div className="group">
            <IconButton
              icon={RotateCwSquare}
              label="Turn right"
              tip="start up"
              onClick={() =>
                setLook({ ...look, rotation: ROTATIONS[(look.rotation / 90 + 1) % ROTATIONS.length] ?? 0 })
              }
            />
            <IconButton
              icon={FlipHorizontal2}
              label="Mirror"
              tip="start up"
              chosen
              pressed={look.mirror}
              onClick={() => setLook({ ...look, mirror: !look.mirror })}
            />
            <Button
              disabledReason={isPlain(look) ? 'This is the original picture' : null}
              onClick={() => setLook(PLAIN)}
            >
              Reset picture
            </Button>
          </div>
          {element.pip === 'active' && !isPlain(look) && (
            <p className="small quiet">Picture-in-Picture shows the original picture. Chrome draws it.</p>
          )}
          <Remember
            source={source}
            player={player}
            part="look"
            kept={site?.look ? describeLook(site.look).toLowerCase() : null}
            same={site?.look ? sameLook(site.look, look) : false}
            blocked={isPlain(look) ? 'Change the picture first.' : null}
          />
        </>
      )}
    </Tray>
  );
}

export function BookmarkButton({ player }: { player: Player }) {
  const { ask, send } = useAlloy();
  const [address, setAddress] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (address !== null) dialog.current?.showModal();
  }, [address]);
  const [saved, setSaved] = useState<number | null>(null);
  useEffect(() => {
    if (saved === null) return;
    const timer = setTimeout(() => setSaved(null), 2500);
    return () => clearTimeout(timer);
  }, [saved]);
  return (
    <>
      <span data-bookmark-player={playerKey(player)}>
        <IconButton
          icon={saved === null ? Bookmark : BookmarkCheck}
          label="Bookmark this moment"
          tip="start up"
          disabledReason={player.can.bookmark.reason}
          onClick={() =>
            void ask('bookmark.preview', { target: player.target }).then((reply) => {
              if (typeof reply?.value === 'string') setAddress(reply.value);
            })
          }
        />
      </span>
      {address !== null && (
        <dialog
          className="bookmark-review"
          ref={dialog}
          aria-label="Review bookmark"
          onClose={() => setAddress(null)}
        >
          <p>Alloy will keep this address, the title and this moment on this computer.</p>
          <p>
            <code>{address}</code>
          </p>
          <p className="small">
            Alloy removes the query and fragment. The path and title may still be private.
          </p>
          <div className="group">
            <Button onClick={() => dialog.current?.close()}>Cancel</Button>
            <Button
              primary
              onClick={() => {
                dialog.current?.close();
                void send('bookmark.add', { target: player.target, address }).then((ok) =>
                  setSaved(ok ? Date.now() : null),
                );
              }}
            >
              Save bookmark
            </Button>
          </div>
        </dialog>
      )}
      <span role="status" className="visually-hidden">
        {saved !== null && 'Bookmark saved'}
      </span>
    </>
  );
}

/** The time after which an attempt cannot still be going on, for a worker that was stopped in the middle. */
const JUMP_LIMIT = 30_000;

export function Bookmarks() {
  const { state, playback, send } = useAlloy();
  const [confirming, setConfirming] = useState(false);
  const { bookmarks } = playback;
  const jump = state?.jump ?? null;
  const players = state ? listSources(state).flatMap((source) => source.players) : [];
  const now = useNow(jump?.status === 'opening');
  return (
    <details className="kept">
      <summary>{`Bookmarks, ${bookmarks.length} kept`}</summary>
      <div className="kept-body">
        {bookmarks.length === 0 ? (
          <p className="small quiet">
            No bookmarks yet. The bookmark button of a player keeps the moment it is at.
          </p>
        ) : (
          <ul className="rows">
            {bookmarks.map((b) => {
              const mine = jump?.bookmarkId === b.id ? jump : null;
              const opening = mine?.status === 'opening' && now - mine.at < JUMP_LIMIT;
              const choosing = mine?.status === 'choose';
              const failed = mine && !opening && !choosing && mine.status !== 'done';
              const place = `${b.title} at ${formatTime(b.time)}`;
              const url = new URL(b.address);
              return (
                <li className="row" key={b.id}>
                  <div className="identity">
                    <span className="number bookmark-time">{formatTime(b.time)}</span>
                    <div className="identity-text">
                      <h3 className="clip" title={b.title}>
                        {b.title}
                      </h3>
                      <p className="small quiet clip" title={b.address}>
                        {url.host + url.pathname + url.search}
                      </p>
                    </div>
                    <Button
                      label={`Open ${place}`}
                      disabledReason={opening ? 'Opening the page' : null}
                      onClick={() => void send('bookmark.open', { id: b.id })}
                    >
                      Open
                    </Button>
                    <IconButton
                      icon={Trash2}
                      label={`Delete ${place}`}
                      tip="end up"
                      onClick={() => void send('bookmark.delete', { id: b.id })}
                    />
                  </div>
                  {choosing && (
                    <div className="group">
                      {mine.choices?.map((target, index) => {
                        const player = players.find((p) => sameTarget(p.target, target));
                        return (
                          <Button
                            key={index}
                            disabledReason={player ? null : 'This player has changed'}
                            onClick={() =>
                              void send('bookmark.select', { operation: mine.operation, target })
                            }
                          >
                            {player
                              ? `Seek player ${index + 1} (${player.element.kind}, ${formatTime(player.element.time)})`
                              : `Player ${index + 1} changed`}
                          </Button>
                        );
                      })}
                    </div>
                  )}
                  <p
                    role="status"
                    className={opening || failed || choosing ? 'small quiet' : 'visually-hidden'}
                  >
                    {opening
                      ? 'Opening the page and looking for the player.'
                      : choosing
                        ? 'Choose the player you want to move. Alloy could not identify the original.'
                        : failed
                          ? ERROR_COPY[mine.code ?? 'timeout']
                          : mine && 'At the saved moment.'}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
        <p className="small quiet">
          Kept on this computer until you delete them. Addresses omit queries and fragments. Titles and paths
          may still be private.
        </p>
        {bookmarks.length > 1 && (
          <div className="group">
            <Button
              onClick={() => {
                if (confirming) void send('bookmark.delete', { id: null });
                setConfirming(!confirming);
              }}
            >
              {confirming ? `Confirm deleting ${count(bookmarks.length, 'bookmark')}` : 'Delete all'}
            </Button>
          </div>
        )}
      </div>
    </details>
  );
}
