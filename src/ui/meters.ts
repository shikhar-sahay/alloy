// Live levels for the views. Asks for them only while something on screen shows them.
import { useEffect, useRef, useState } from 'react';
import { isMeterFrame, METER_CHANNEL, WATCH_INTERVAL } from '../core/meters.ts';
import type { Checked } from '../core/validate.ts';

export type MeterFrame = Checked<typeof isMeterFrame>;
type Reader = (frame: MeterFrame | null) => void;

const readers = new Set<Reader>();
/** Who wants frequencies, latest last. The audio page analyses one signal at a time. */
const wanted: number[] = [];
let channel: BroadcastChannel | null = null;
let asking: ReturnType<typeof setInterval> | undefined;
let quiet: ReturnType<typeof setTimeout> | undefined;

const tell = (frame: MeterFrame | null) => {
  for (const read of readers) read(frame);
};
const view = crypto.randomUUID();
let watching = false;
const say = (on: boolean) => {
  if (on || watching)
    channel?.postMessage({
      type: 'watch',
      view,
      watching: on,
      spectrum: on ? (wanted.at(-1) ?? null) : null,
    });
  watching = on;
};
const ask = () => say(document.visibilityState === 'visible');
const leave = () => say(false);

function open(): void {
  channel = new BroadcastChannel(METER_CHANNEL);
  channel.onmessage = ({ data }: MessageEvent<unknown>) => {
    if (!isMeterFrame(data)) return;
    clearTimeout(quiet);
    // When readings stop, the meters must fall to nothing instead of standing still.
    quiet = setTimeout(() => tell(null), 400);
    tell(data);
  };
  asking = setInterval(ask, WATCH_INTERVAL);
  document.addEventListener('visibilitychange', ask);
  addEventListener('pagehide', leave);
  ask();
}

function close(): void {
  leave();
  clearInterval(asking);
  clearTimeout(quiet);
  document.removeEventListener('visibilitychange', ask);
  removeEventListener('pagehide', leave);
  channel?.close();
  channel = null;
}

/** Calls back about fifteen times a second, outside React, because nothing but a few bars changes. */
export function useMeters(read: Reader, spectrumOf: number | null = null): void {
  const latest = useRef(read);
  useEffect(() => {
    latest.current = read;
  });
  useEffect(() => {
    const reader: Reader = (frame) => latest.current(frame);
    readers.add(reader);
    if (spectrumOf !== null) wanted.push(spectrumOf);
    if (channel) ask();
    else open();
    return () => {
      readers.delete(reader);
      if (spectrumOf !== null) wanted.splice(wanted.lastIndexOf(spectrumOf), 1);
      if (readers.size === 0) close();
    };
  }, [spectrumOf]);
}

/** A reading for text, which changes twice a second so that it can be read. */
export function useReading<T>(pick: (frame: MeterFrame) => T | null): T | null {
  const [reading, setReading] = useState<T | null>(null);
  const last = useRef(0);
  useMeters((frame) => {
    const now = performance.now();
    if (frame && now - last.current < 500) return;
    last.current = now;
    setReading(frame && pick(frame));
  });
  return reading;
}
