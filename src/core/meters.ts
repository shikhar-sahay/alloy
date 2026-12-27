// Live levels. They go straight from the audio page to an open view over a BroadcastChannel, which only
// Alloy's own pages can join. They never pass through the worker, storage or a log.
import { bool, finite, int, list, nullable, object, oneOf, text } from './validate.ts';

export const METER_CHANNEL = 'alloy-meters';
/**
 * The audio page measures while it keeps hearing this from a visible view. A view that goes away says so, and
 * one that cannot, because it was closed, is forgotten after the timeout.
 */
export const WATCH_INTERVAL = 1000;
export const WATCH_TIMEOUT = 2500;
export const SPECTRUM_BANDS = 40;
export const SPECTRUM = { from: 30, to: 18_000 } as const;

export const isWatch = object({
  type: oneOf(['watch']),
  /** Which view is asking. Views come and go independently. A random name, made when the view opens. */
  view: text(40),
  watching: bool,
  /** Whose frequencies this view shows: a tab, the whole mix as 0, or nobody's. */
  spectrum: nullable(int),
});
export const MIX = 0;

const isPair = (v: unknown): v is [number, number] => list(finite, 2)(v) && v.length === 2;
export const isMeterFrame = object({
  type: oneOf(['levels']),
  output: object({ peak: isPair, before: finite, reduction: finite }),
  channels: list(
    object({
      tabId: int,
      peak: isPair,
      reduction: finite,
      loudness: nullable(finite),
      cut: finite,
      added: finite,
    }),
    100,
  ),
  /** Level in dBFS of each band, from low to high. Null when there is nothing new. */
  spectrum: nullable(object({ of: int, bands: list(finite, SPECTRUM_BANDS) })),
});
