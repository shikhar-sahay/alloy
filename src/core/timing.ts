// When the steps of a start happened, for whoever works on the delay. Names and times only: no tab, no address,
// no sound. The marks stay in the memory of the page that made them and are cleared by the next start. A copy
// from the Chrome Web Store has an update address in its manifest and makes none.
// The audio page cannot read the manifest, so the worker tells it through its address.
export const TIMED = '?timed';
const developing = () =>
  typeof chrome.runtime.getManifest === 'function'
    ? !('update_url' in chrome.runtime.getManifest())
    : 'location' in globalThis && location.search === TIMED;
let on: boolean | null = null;
export const isTiming = () => (on ??= developing());

const PREFIX = 'alloy:';
export function mark(step: string): void {
  if (isTiming()) performance.mark(PREFIX + step);
}
/** The first step of a start. Forgets the start before it. */
export function markFirst(step: string): void {
  if (!isTiming()) return;
  performance.clearMarks();
  performance.mark(PREFIX + step);
}
