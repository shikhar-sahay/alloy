// Views hold no media state of their own. They read what the worker wrote and are told when it changes,
// so the popup and side panel always agree, and neither keeps the worker awake.
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { toAlloyError, type ErrorCode } from '../core/errors.ts';
import { call, type Params, type RequestType } from '../core/messaging.ts';
import type { AlloyState } from '../core/model.ts';
import { DEFAULT_SETTINGS, parseSettings, SETTINGS_KEY, type Settings } from '../core/settings.ts';
import { EMPTY_PLAYBACK, parsePlayback, PLAYBACK_KEY, type PlaybackLibrary } from '../core/playback.ts';
import { EMPTY_LIBRARY, LIBRARY_KEY, parseLibrary, type Library } from '../core/sound.ts';

interface Snapshot {
  state: AlloyState | null;
  settings: Settings;
  /** Profiles and site sounds the user keeps. */
  library: Library;
  /** Sites with a remembered speed or picture, and bookmarks. */
  playback: PlaybackLibrary;
}

let snapshot: Snapshot = {
  state: null,
  settings: DEFAULT_SETTINGS,
  library: EMPTY_LIBRARY,
  playback: EMPTY_PLAYBACK,
};
const listeners = new Set<() => void>();

function set(change: Partial<Snapshot>): void {
  snapshot = { ...snapshot, ...change };
  for (const notify of listeners) notify();
}

/** Loads the first snapshot before anything renders, so the theme never flashes. */
export async function connect(): Promise<void> {
  const changed = { session: false, local: false, library: false, playback: false };
  chrome.storage.session.onChanged.addListener((changes) => {
    if (!changes.state) return;
    changed.session = true;
    set({ state: (changes.state.newValue as AlloyState | undefined) ?? null });
  });
  chrome.storage.local.onChanged.addListener((changes) => {
    const kept = changes[LIBRARY_KEY];
    if (kept) {
      changed.library = true;
      set({ library: parseLibrary(kept.newValue) });
    }
    const playback = changes[PLAYBACK_KEY];
    if (playback) {
      changed.playback = true;
      set({ playback: parsePlayback(playback.newValue) });
    }
    const change = changes[SETTINGS_KEY];
    if (!change) return;
    changed.local = true;
    set({ settings: parseSettings(change.newValue) });
  });
  const [session, local] = await Promise.all([
    chrome.storage.session.get('state'),
    chrome.storage.local.get([SETTINGS_KEY, LIBRARY_KEY, PLAYBACK_KEY]),
  ]);
  set({
    ...(!changed.session && { state: (session.state as AlloyState | undefined) ?? null }),
    ...(!changed.local && { settings: parseSettings(local[SETTINGS_KEY]) }),
    ...(!changed.library && { library: parseLibrary(local[LIBRARY_KEY]) }),
    ...(!changed.playback && { playback: parsePlayback(local[PLAYBACK_KEY]) }),
  });
}

export function useSnapshot(): Snapshot {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => snapshot,
  );
}

type Ask = <K extends RequestType<'worker'>>(
  type: K,
  params: Params<'worker', K>,
) => Promise<{ value: unknown } | null>;
type Send = <K extends RequestType<'worker'>>(type: K, params: Params<'worker', K>) => Promise<boolean>;

export interface Alloy extends Snapshot {
  /** False until the browser has been checked once since this view opened. */
  ready: boolean;
  /** The worker cannot be reached at all. */
  broken: boolean;
  error: ErrorCode | null;
  /** Resolves to whether it worked. Failures are shown to the user, so callers need no error handling. */
  send: Send;
  /** Like send, for requests with an answer. Null if it failed, which is then already shown. */
  ask: Ask;
  refresh: () => void;
}

export const AlloyContext = createContext<Alloy | null>(null);

export function useAlloy(): Alloy {
  const alloy = use(AlloyContext);
  if (!alloy) throw new Error('AlloyContext is missing');
  return alloy;
}

export function useAlloyValue(): Alloy {
  const { state, settings, library, playback } = useSnapshot();
  const [ready, setReady] = useState(false);
  const [broken, setBroken] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const bookmarkRequest = useRef(0);

  const ask: Ask = useCallback(async (type, params) => {
    const generation =
      type === 'bookmark.open' || type === 'bookmark.select' ? ++bookmarkRequest.current : null;
    const current = () => generation === null || generation === bookmarkRequest.current;
    try {
      // The worker answers for a file after 20 seconds at most, also if it is not done by then.
      const timeout =
        type === 'download.start' || type === 'download.retry' || type === 'bookmark.open'
          ? 40_000
          : /^(group|download)\./.test(type)
            ? 20_000
            : undefined;
      const value = await call('worker', type, params, timeout);
      if (current()) setError(null);
      return { value };
    } catch (e) {
      const { code } = toAlloyError(e);
      // A refused start is explained next to the tab it belongs to.
      // A step or a jump that the user replaced with the next one is no failure.
      const replaced = type === 'media.command' && code === 'cancelled';
      if (type !== 'capture.start' && !replaced && current()) setError(code);
      return null;
    }
  }, []);
  const send: Send = useCallback(async (type, params) => (await ask(type, params)) !== null, [ask]);

  const refresh = useCallback(() => {
    void call('worker', 'state.refresh', {})
      .then(
        () => setBroken(false),
        () => setBroken(true),
      )
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    refresh();
    // A side panel can stay open for hours. Look again when the user comes back to it.
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refresh]);

  useEffect(() => {
    const light = matchMedia('(prefers-color-scheme: light)');
    const apply = () => {
      const theme = settings.theme === 'system' ? (light.matches ? 'light' : 'dark') : settings.theme;
      document.documentElement.dataset.theme = theme;
    };
    apply();
    light.addEventListener('change', apply);
    return () => light.removeEventListener('change', apply);
  }, [settings.theme]);

  return useMemo(
    () => ({ state, settings, library, playback, ready, broken, error, send, ask, refresh }),
    [state, settings, library, playback, ready, broken, error, send, ask, refresh],
  );
}

/** The clock behind a moving playback position. Stops when nothing moves. */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

/** Changes closer together than this are one movement, of which the end is sent. */
const PACE_MS = 30;

/** Shows a dragged value at once, sends it when the movement pauses, and then follows the confirmed one. */
export function useDraft<T extends number | object>(
  value: T,
  commit: (value: T) => void,
): [T, (value: T) => void] {
  const [draft, setDraft] = useState<T | null>(null);
  const latest = useRef(commit);
  useEffect(() => {
    latest.current = commit;
  });
  // Sending belongs to the event, not to an effect: the next render can remove this control, and with it every
  // effect that has not run. What was set still counts then.
  const [movement] = useState(() => {
    let waiting: { value: T } | null = null;
    let changed = -Infinity;
    let soon: ReturnType<typeof setTimeout> | undefined;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const send = () => {
      clearTimeout(soon);
      const last = waiting;
      waiting = null;
      if (last) latest.current(last.value);
    };
    return {
      set: (next: T) => {
        const now = performance.now();
        const series = now - changed < PACE_MS;
        changed = now;
        waiting = { value: next };
        setDraft(next);
        clearTimeout(soon);
        clearTimeout(settle);
        settle = setTimeout(() => setDraft(null), 600);
        // One change goes out at once, because a popup can close right after it. A series waits for its end.
        if (series) soon = setTimeout(send, PACE_MS);
        else send();
      },
      end: () => {
        clearTimeout(settle);
        send();
      },
    };
  });
  useEffect(() => movement.end, [movement]);
  return [draft ?? value, movement.set];
}
