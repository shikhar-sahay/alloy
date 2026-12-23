// A few composable type guards. Everything that crosses a trust boundary goes through one of these.

export type Check<T> = (value: unknown) => value is T;
export type Checked<C> = C extends Check<infer T> ? T : never;

export const bool: Check<boolean> = (v): v is boolean => typeof v === 'boolean';
export const finite: Check<number> = (v): v is number => typeof v === 'number' && Number.isFinite(v);
export const int: Check<number> = (v): v is number => Number.isInteger(v);

/** URL.canParse arrived in Chrome 120. The constructor also works on the minimum Chrome 116. */
export function parseUrl(value: string, base?: string): URL | null {
  try {
    return new URL(value, base);
  } catch {
    return null;
  }
}

export function range(min: number, max: number): Check<number> {
  return (v): v is number => finite(v) && v >= min && v <= max;
}

export function text(maxLength: number): Check<string> {
  return (v): v is string => typeof v === 'string' && v.length <= maxLength;
}

export function oneOf<const T extends readonly (string | number)[]>(options: T): Check<T[number]> {
  return (v): v is T[number] => (options as readonly unknown[]).includes(v);
}

export function nullable<T>(check: Check<T>): Check<T | null> {
  return (v): v is T | null => v === null || check(v);
}

export function list<T>(check: Check<T>, maxLength: number): Check<T[]> {
  return (v): v is T[] => Array.isArray(v) && v.length <= maxLength && v.every((x) => check(x));
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Exact: unknown keys are rejected, so nothing unexpected is carried along. */
export function object<S extends Record<string, Check<unknown>>>(
  shape: S,
): Check<{ [K in keyof S]: Checked<S[K]> }> {
  const keys = Object.keys(shape);
  return (v): v is { [K in keyof S]: Checked<S[K]> } =>
    isRecord(v) &&
    Object.keys(v).every((k) => Object.hasOwn(shape, k)) &&
    keys.every((k) => shape[k]?.(v[k]) === true);
}

/** Like object, but any key may be missing. */
export function partial<S extends Record<string, Check<unknown>>>(
  shape: S,
): Check<{ [K in keyof S]?: Checked<S[K]> }> {
  return (v): v is { [K in keyof S]?: Checked<S[K]> } =>
    isRecord(v) && Object.entries(v).every(([k, x]) => Object.hasOwn(shape, k) && shape[k]?.(x) === true);
}
