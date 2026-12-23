import type { ErrorCode } from '../core/errors.ts';

/** What went wrong and what to do about it, in the user's terms. */
export const ERROR_COPY: Record<ErrorCode, string> = {
  'activation-required':
    'Chrome lets Alloy control a tab only after you open Alloy there. Go to the tab and click the Alloy icon.',
  'permission-required': 'Alloy needs access to this site first.',
  'already-captured': 'Something else is already using this tab’s audio. Stop it, then try again.',
  'not-captured': 'Volume control is off for this tab. Turn it on again.',
  'capture-failed': 'Volume control could not start. The tab’s normal sound is back. Try again.',
  interrupted: 'Volume control was interrupted. The tab’s normal sound is back.',
  'left-site': 'Volume control stopped because the tab went to a different site.',
  'playback-blocked': 'The site has not allowed playback yet. Click once on its page, then try again.',
  'rate-rejected': 'The browser or player did not keep the requested speed.',
  'seek-failed': 'The player did not reach the requested position.',
  'stale-target': 'That player is no longer there.',
  unsupported: 'This player did not accept that.',
  'invalid-message': 'Alloy could not do that. Reload the extension if it keeps happening.',
  'not-allowed': 'Alloy could not do that. Reload the extension if it keeps happening.',
  timeout: 'Alloy took too long to respond. Try again.',
  internal: 'Alloy could not do that. Try again.',
};

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const pad = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

export const formatPercent = (level: number): string => `${Math.round(level * 100)}%`;
