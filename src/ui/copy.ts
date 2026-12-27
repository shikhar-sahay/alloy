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
  'seek-failed': 'Alloy could not confirm the requested position. The player may still be seeking.',
  'stale-target': 'That player is no longer there.',
  unsupported: 'This player did not accept that.',
  'not-kept': 'The site changed it back straight away.',
  'track-unchanged': 'The site did not change track. This may be the end of its list.',
  'range-invalid':
    'These marks do not work here. The second has to come at least half a second after the first, in the part of the media that can be reached.',
  'frame-unconfirmed': 'Chrome did not confirm the final frame. Try again with the video visible.',
  'no-frame': 'There is no further frame to step to.',
  'look-rejected': 'The site sets the picture itself, so Alloy left it as it was.',
  'no-bookmark': 'That bookmark was deleted.',
  'bookmark-incognito': 'Alloy does not keep bookmarks from Incognito tabs.',
  cancelled: 'This request was replaced or interrupted. Try again.',
  'bookmark-access':
    'The page is open, but Alloy may not look into it yet. Click the Alloy icon there, then choose the bookmark again.',
  'bookmark-mismatch':
    'The page is open, but no player there matches this bookmark. Start the video if it has not loaded, then choose the bookmark again.',
  'bookmark-ambiguous':
    'Several players on that page match this bookmark, so Alloy did not guess. Its time is shown in the list.',
  'track-gone': 'This track changed or is no longer there. Open it again to see its present text.',
  'track-loading': 'Chrome is still loading this track. Try again in a moment.',
  'track-failed':
    'Chrome could not load this track. The file is missing, is not WebVTT, or comes from a site that does not share it.',
  'track-empty': 'This track has no text yet.',
  'text-format': 'This is not a WebVTT or SubRip file, or none of its times make sense.',
  'text-empty': 'Nothing is left to show or save here.',
  'text-too-long': 'This file is too large. Alloy reads subtitle files up to 5 MB.',
  'text-encoding': 'This file is not saved as UTF-8 or UTF-16. Save it again as UTF-8 in a text editor.',
  'text-incognito': 'Alloy does not save text from Incognito tabs.',
  'text-protected': 'This media is protected against copying, so its text is not saved.',
  'text-disabled': 'The site turned off saving for this player, so its text is not saved.',
  'queue-full': 'The queue is full. Wait until a file is done, or cancel one.',
  'queue-lost': 'Chrome stopped Alloy before this file’s turn. Nothing was read. Try again to save it.',
  'downloads-off': 'Allow downloads first. Chrome asks when you choose Allow.',
  'already-saving': 'This file is already being saved.',
  'not-eligible': 'This file can no longer be saved. Load it again, then try again.',
  incognito:
    'Alloy does not save from Incognito tabs, because Chrome would record it in your normal profile.',
  'wrong-type': 'The site sent something other than the expected file, so Alloy stopped it.',
  'left-scope': 'Chrome reported an unexpected file address. Check Chrome’s download list.',
  'redirected-file': 'The file link redirects. Alloy stopped before following it.',
  'file-refused': 'The site refused to give the file.',
  'file-unavailable': 'The site did not provide this file. It may have moved.',
  'file-too-large': 'This file is larger than the 2 GB Alloy can save.',
  'file-network': 'The connection was lost. Save it again from the player.',
  'disk-space': 'There is not enough free disk space. Alloy needs room for the file twice while it saves.',
  'no-sound': 'This file has no sound.',
  'sound-layout':
    'The sound of this file cannot be taken out without converting it. Save the whole file instead.',
  'sound-protected': 'The sound in this file is protected against copying.',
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

/** A time with decimals, for marks and frames. */
export function formatMoment(seconds: number, digits = 1): string {
  // Rounded first, so that 59.96 becomes 1:00.0 and not 0:60.0.
  const rounded = Number(Math.max(0, seconds).toFixed(digits));
  const [, fraction = ''] = rounded.toFixed(digits).split('.');
  return `${formatTime(rounded)}.${fraction}`;
}

/** Reads what formatMoment writes, and plain seconds. Null for anything else. */
export function parseMoment(value: string): number | null {
  const match = /^(?:(?:(\d{1,3}):)?(\d{1,3}):)?(\d{1,6}(?:[.,]\d{1,3})?)$/.exec(value.trim());
  if (!match) return null;
  const [, h = '0', m = '0', s = ''] = match;
  const seconds = Number(s.replace(',', '.'));
  // After a colon there are only sixty seconds, and after another only sixty minutes.
  if ((match[2] !== undefined && seconds >= 60) || (match[1] !== undefined && Number(m) >= 60)) return null;
  return Number(h) * 3600 + Number(m) * 60 + seconds;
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
