// Live levels. They go straight from the audio page to an open view over a BroadcastChannel, which only
// Alloy's own pages can join. They never pass through the worker, storage or a log.
import { finite, int, list, nullable, object, oneOf } from './validate.ts';

export const METER_CHANNEL = 'alloy-meters';
/** The audio page measures while it keeps hearing this from a visible view, and stops soon after. */
export const WATCH_INTERVAL = 1000;
export const WATCH_TIMEOUT = 2500;
export const SPECTRUM_BANDS = 40;
export const SPECTRUM = { from: 30, to: 18_000 } as const;

export const isWatch = object({
  type: oneOf(['watch']),
  /** Whose frequencies to analyse: a tab, the whole mix as 0, or nobody. */
  spectrum: nullable(int),
});
export const MIX = 0;

const isPair = (v: unknown): v is [number, number] => list(finite, 2)(v) && v.length === 2;
export const isMeterFrame = object({
  type: oneOf(['levels']),
  output: object({ peak: isPair, before: finite, reduction: finite }),
  channels: list(
    object({ tabId: int, peak: isPair, reduction: finite, loudness: nullable(finite), cut: finite }),
    100,
  ),
  /** Level in dBFS of each band, from low to high. */
  spectrum: nullable(object({ of: int, bands: list(finite, SPECTRUM_BANDS) })),
});
