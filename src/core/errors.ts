export const ERROR_CODES = [
  'activation-required',
  'permission-required',
  'already-captured',
  'not-captured',
  'capture-failed',
  'interrupted',
  'left-site',
  'playback-blocked',
  'rate-rejected',
  'seek-failed',
  'stale-target',
  'unsupported',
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
