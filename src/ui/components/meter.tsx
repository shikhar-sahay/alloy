import { useRef } from 'react';
import { MIX } from '../../core/meters.ts';
import { toDb } from '../../core/sound.ts';
import { formatDb } from '../copy.ts';
import { useMeters, type MeterFrame } from '../meters.ts';

const FLOOR = -60;
/** How far the bar falls back in one reading, in dB. Rises are immediate. */
const FALL = 2.4;
const place = (db: number) => Math.max(0, Math.min(1, 1 - db / FLOOR));

const levelsOf = (frame: MeterFrame | null, of: number) =>
  of === MIX ? frame?.output.peak : frame?.channels.find((c) => c.tabId === of)?.peak;

/**
 * Left over right, as measured on the way to the speakers: a tab after its volume, or the whole mix after
 * the limiter. The scale runs from -60 to 0 dBFS.
 */
export function Meter({ of, label }: { of: number; label: string }) {
  const root = useRef<HTMLDivElement>(null);
  const shown = useRef([FLOOR, FLOOR]);
  const drawn = useRef(false);
  const spoken = useRef(0);
  useMeters((frame) => {
    const { current } = root;
    if (!current) return;
    const peaks = levelsOf(frame, of) ?? [0, 0];
    const before = shown.current;
    shown.current = peaks.map((p, i) =>
      Math.max(FLOOR, toDb(p), frame ? (before[i] ?? FLOOR) - FALL : FLOOR),
    );
    shown.current.forEach((db, i) => {
      // A steady or silent tab costs nothing to draw.
      if (Math.abs(db - (before[i] ?? 0)) > 0.05 || !drawn.current)
        current.style.setProperty(i ? '--r' : '--l', String(place(db)));
      else shown.current[i] = before[i] ?? db;
    });
    drawn.current = true;
    const now = performance.now();
    if (frame && now - spoken.current < 500) return;
    spoken.current = now;
    const top = Math.max(...shown.current);
    current.setAttribute('aria-valuenow', String(Math.round(top)));
    current.setAttribute('aria-valuetext', top > FLOOR ? formatDb(Math.round(top)) : 'Silent');
  });
  return (
    <div
      ref={root}
      className="meter"
      role="meter"
      aria-label={label}
      aria-valuemin={FLOOR}
      aria-valuemax={0}
      aria-valuenow={FLOOR}
      aria-valuetext="Silent"
    >
      <span />
      <span />
    </div>
  );
}
