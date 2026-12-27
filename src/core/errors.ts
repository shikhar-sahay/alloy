export const ERROR_CODES = [
  'activation-required',
  'permission-required',
  'already-captured',
  'not-captured',
  'capture-failed',
  'interrupted',
  'left-site',
  'level-failed',
  'playback-blocked',
  'rate-rejected',
  'seek-failed',
  'stale-target',
  'unsupported',
  'not-kept',
  'track-unchanged',
  'range-invalid',
  'no-frame',
  'frame-unconfirmed',
  'look-rejected',
  'no-bookmark',
  'bookmark-incognito',
  'bookmark-access',
  'cancelled',
  'bookmark-mismatch',
  'bookmark-ambiguous',
  'track-gone',
  'track-loading',
  'track-failed',
  'track-empty',
  'text-format',
  'text-empty',
  'text-too-long',
  'text-encoding',
  'text-incognito',
  'text-protected',
  'text-disabled',
  'downloads-off',
  'queue-full',
  'queue-lost',
  'already-saving',
  'not-eligible',
  'incognito',
  'wrong-type',
  'left-scope',
  'redirected-file',
  'file-refused',
  'file-unavailable',
  'file-too-large',
  'file-network',
  'file-disk',
  'disk-space',
  'no-sound',
  'sound-layout',
  'sound-protected',
  'download-failed',
  'no-record',
  'name-invalid',
  'name-taken',
  'no-profile',
  'too-many',
  'incognito-site',
  'site-changed',
  'bad-file',
  'invalid-message',
  'not-allowed',
  'timeout',
  'internal',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** The only error that crosses contexts. The code is stable, and the detail is for diagnostics, not users. */
export class AlloyError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, detail: string = code) {
    super(detail);
    this.name = 'AlloyError';
    this.code = code;
  }
}

export function toAlloyError(error: unknown): AlloyError {
  if (error instanceof AlloyError) return error;
  return new AlloyError('internal', error instanceof Error ? error.message : String(error));
}
