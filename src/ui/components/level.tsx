// The everyday sound controls: one level, three presets, and the way back. Moving any of them is the user's word
// that Alloy may take over the sound of that tab, so there is no second button to find first.
import { AudioLines, Mic, RotateCcw, SlidersVertical, Speaker, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CaptureSession } from '../../core/model.ts';
import {
  boostDb,
  isActiveSound,
  NEUTRAL,
  presetOf,
  QUICK_PRESETS,
  SOUND_PRESETS,
  type SoundPreset,
} from '../../core/sound.ts';
import type { Source } from '../../core/sources.ts';
import { ERROR_COPY, formatDb } from '../copy.ts';
import { useReading } from '../meters.ts';
import { useAlloy } from '../store.ts';
import { Button, IconButton, LevelFader } from './controls.tsx';
import { Notice } from './feedback.tsx';
import { CaptureState, MuteButton } from './source.tsx';
import { Meter } from './meter.tsx';

const ICONS: Record<string, LucideIcon> = { default: AudioLines, 'voice-boost': Mic, 'bass-boost': Speaker };

/** Applies changes to a tab's sound, turning volume control on first if it is off. Only the last level counts. */
function useSound(source: Source) {
  const { send } = useAlloy();
  const { tabId, session } = source;
  const on = session?.status === 'active';
  const latest = useRef(on);
  useEffect(() => {
    latest.current = on;
  });
  const starting = useRef<Promise<boolean> | null>(null);
  const begin = useCallback((): Promise<boolean> => {
    if (latest.current) return Promise.resolve(true);
    starting.current ??= send('capture.start', { tabId }).finally(() => (starting.current = null));
    return starting.current;
  }, [send, tabId]);
  const wanted = useRef<number | null>(null);
  /** What the user has moved the level to, until the tab has it. Turning control on takes a moment. */
  const [moving, setMoving] = useState<number | null>(null);
  const setLevel = useCallback(
    (volume: number) => {
      const waiting = wanted.current !== null;
      wanted.current = volume;
      if (!latest.current) setMoving(volume);
      if (waiting) return;
      void begin().then(async (ready) => {
        const level = wanted.current;
        wanted.current = null;
        if (ready && level !== null) await send('tab.volume', { tabId, volume: level });
        setMoving(null);
      });
    },
    [begin, send, tabId],
  );
  const setPreset = useCallback(
    async (preset: SoundPreset) => {
      if (await begin())
        await send('tab.sound', { tabId, change: preset.id === 'default' ? NEUTRAL : preset.sound });
    },
    [begin, send, tabId],
  );
  const reset = useCallback(async () => {
    // The level first: it can only make things quieter or leave them, so nothing jumps up in between.
    await send('tab.volume', { tabId, volume: 1 });
    await send('tab.sound', { tabId, change: NEUTRAL });
  }, [send, tabId]);
  return { on, moving, setLevel, setPreset, reset };
}

/** What the number on the slider means for the sound that is playing now. */
export function BoostNote({ source, session }: { source: Source; session: CaptureSession }) {
  const added = useReading((f) => f.channels.find((c) => c.tabId === source.tabId)?.added ?? null);
  const asked = boostDb(session.volume) + (session.processing.bypass ? 0 : session.processing.lift);
  if (session.volume <= 1) return null;
  return (
    <p className="small quiet boost-note">
      {`Lifts quiet sound by up to ${formatDb(Math.round(asked))}. `}
      {added === null
        ? 'Loud sound stays as it is.'
        : added < 0.5
          ? 'This is loud already, so nothing is added.'
          : added < asked - 1
            ? `Now ${formatDb(Math.round(added))}, because this is not that quiet.`
            : `Now ${formatDb(Math.round(added))}.`}
    </p>
  );
}

/** Every preset, for the Mixer. */
export function PresetPicker({ source }: { source: Source }) {
  const { setPreset } = useSound(source);
  const current = source.session ? presetOf(source.session.processing) : undefined;
  return (
    <div className="option">
      <h4>Presets</h4>
      <div className="presets many" role="group" aria-label="Sound presets">
        {SOUND_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className="preset"
            aria-pressed={current?.id === p.id}
            title={p.about}
            onClick={() => void setPreset(p)}
          >
            {p.name}
          </button>
        ))}
      </div>
      <p className="small quiet">{current ? current.about : 'You changed the sound yourself.'}</p>
    </div>
  );
}

interface SoundCardProps {
  source: Source;
  /** Chrome lets Alloy take over a tab's sound only where the user opened Alloy. */
  reachable: boolean;
  onMix: () => void;
}

export function SoundCard({ source, reachable, onMix }: SoundCardProps) {
  const { send } = useAlloy();
  const { tabId, session, title, notice } = source;
  const { on, moving, setLevel, setPreset, reset } = useSound(source);
  const [starting, setStarting] = useState(false);
  const blocked = !session && (!reachable || notice === 'activation-required');
  const processing = session?.processing ?? NEUTRAL;
  const current = presetOf(processing);
  const changed = session !== null && (session.volume !== 1 || isActiveSound(processing));
  return (
    <section className="sound-card" aria-label="Sound">
      <div className="sound-head">
        <h2>Sound</h2>
        <span className="small quiet">{session ? <CaptureState source={source} /> : 'Original sound'}</span>
        <IconButton icon={SlidersVertical} label="Open Mixer" tip="end up" onClick={onMix} />
        <MuteButton source={source} tip="end up" />
      </div>
      {blocked ? (
        <div className="sound-blocked">
          <p className="small quiet">Open Alloy in that tab to change its sound.</p>
          <Button onClick={() => void send('tab.focus', { tabId })}>Go to tab</Button>
        </div>
      ) : (
        <>
          <div className="level main">
            <LevelFader
              label={`Volume of ${title}`}
              value={moving ?? session?.volume ?? 1}
              muted={source.muted}
              onChange={setLevel}
            />
          </div>
          {on && <Meter of={tabId} label={`Level of ${title}`} />}
          {on && session && <BoostNote source={source} session={session} />}
          <div className="presets" role="group" aria-label="Sound presets">
            {QUICK_PRESETS.map((p) => {
              const Icon = ICONS[p.id] ?? AudioLines;
              return (
                <button
                  key={p.id}
                  type="button"
                  className="preset"
                  aria-pressed={current?.id === p.id}
                  aria-description={p.about}
                  title={p.about}
                  disabled={starting}
                  onClick={() => {
                    if (!session && p.id === 'default') return;
                    setStarting(true);
                    void setPreset(p).finally(() => setStarting(false));
                  }}
                >
                  <Icon size={14} strokeWidth={2} aria-hidden />
                  {p.name}
                </button>
              );
            })}
          </div>
          <div className="sound-foot">
            <Button
              icon={RotateCcw}
              label="Reset sound to the original"
              disabledReason={changed ? null : 'This is the original sound'}
              onClick={() => void reset()}
            >
              Reset
            </Button>
            {session ? (
              <Button
                label={`Stop volume control for ${title}`}
                onClick={() => void send('capture.stop', { tabId })}
              >
                Stop
              </Button>
            ) : (
              <p className="small quiet">Alloy takes over this tab’s sound when you change something here.</p>
            )}
          </div>
        </>
      )}
      <div role="status" className={notice ? undefined : 'visually-hidden'}>
        {notice && (
          <Notice tone="warn">
            <p className="small">{ERROR_COPY[notice]}</p>
          </Notice>
        )}
      </div>
    </section>
  );
}
