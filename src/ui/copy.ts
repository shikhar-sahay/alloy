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
  'level-failed': 'This tab did not take its new level. Stop volume control to get its normal sound back.',
  'left-site': 'Volume control stopped because the tab went to a different site.',
  'playback-blocked': 'The site has not allowed playback yet. Click once on its page, then try again.',
  'rate-rejected': 'The browser or player did not keep the requested speed.',
  'seek-failed': 'The player did not reach the requested position.',
  'stale-target': 'That player is no longer there.',
  unsupported: 'This player did not accept that.',
  'not-kept': 'The site changed it back straight away.',
  'track-unchanged': 'The site did not change track. This may be the end of its list.',
  'downloads-off': 'Allow downloads first. Chrome asks when you choose Allow.',
  'already-saving': 'This file is already being saved.',
  'not-eligible': 'This file can no longer be saved. Load it again, then try again.',
  incognito:
    'Alloy does not save from Incognito tabs, because Chrome would record it in your normal profile.',
  'wrong-type': 'The site sent something other than the expected video, so Alloy stopped it.',
  'left-scope': 'Chrome reported an unexpected file address. Check Chrome’s download list.',
  'redirected-file': 'The file link redirects. Alloy stopped before following it.',
  'file-refused': 'The site refused to give the file.',
  'file-unavailable': 'The site did not provide this file. It may have moved.',
  'file-too-large': 'This video exceeds the 64 MiB limit for an Alloy download.',
  'file-network': 'The connection was lost. Save it again from the player.',
  'file-disk': 'The file could not be written. Check your disk space and folder.',
  'download-failed': 'Chrome could not save this file.',
  'no-record': 'Chrome no longer has this file at the place it was saved.',
  'name-invalid': 'Give the profile a name of 1 to 40 characters.',
  'name-taken': 'Another profile already has that name.',
  'no-profile': 'That profile was deleted. Save it as a new one.',
  'too-many': 'The list is full. Delete one first.',
  'incognito-site': 'Alloy does not remember sites from Incognito tabs.',
  'site-changed': 'Nothing was remembered, because the tab is closed or shows a different site now.',
  'bad-file': 'This is not an Alloy profile file, or nothing in it could be used.',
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

/** With a real minus sign, which screen readers and tables both like better. */
export const formatDb = (db: number): string =>
  `${db > 0 ? '+' : db < 0 ? '−' : ''}${Math.abs(Math.round(db * 10) / 10)} dB`;

export const formatBalance = (balance: number): string =>
  balance === 0 ? 'Center' : `${Math.round(Math.abs(balance) * 100)}% ${balance < 0 ? 'left' : 'right'}`;

export const formatPercent = (level: number): string => `${Math.round(level * 100)}%`;

/** Sizes as Chrome shows them, in steps of 1024. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = -1;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit] ?? ''}`;
}

export const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
