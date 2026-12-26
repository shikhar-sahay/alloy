import { useEffect, useRef } from 'react';
import { PLAYBACK_RATE } from '../core/model.ts';
import { roundRate } from '../core/playback.ts';
import { isPlaying, type Player, type Source } from '../core/sources.ts';
import { playerKey, useCommand } from './components/playback.tsx';
import { useAlloy } from './store.ts';

/** What single keys do while an Alloy view has the keyboard. Settings shows this list. */
export const PLAYBACK_KEYS = [
  { keys: 'K or Space', does: 'Play or pause' },
  { keys: 'J, L or ←, →', does: 'Skip back or forward' },
  { keys: ', and .', does: 'Previous or next frame' },
  { keys: '[ and ]', does: 'Slower or faster by 0.1×' },
  { keys: '1', does: 'Normal speed' },
  { keys: 'A and B', does: 'Set start or end of a repeated part' },
  { keys: 'R', does: 'Repeat all' },
  { keys: 'S', does: 'Bookmark this moment' },
  { keys: 'M', does: 'Mute' },
  { keys: 'P', does: 'Picture-in-Picture' },
] as const;

/** Controls that use some of these keys themselves. */
function takesKey(target: EventTarget | null, key: string): boolean {
  if (!(target instanceof HTMLElement)) return false;
  // A slider moves with the arrows and does nothing with letters.
  if (target.matches('input[type=range]')) return key.length > 1;
  if (target.isContentEditable || target.matches('input, select, textarea')) return true;
  return key === ' ' && target.closest('button, summary, a') !== null;
}

export function usePlaybackKeys(source: Source | null | undefined): void {
  const { settings, send } = useAlloy();
  const player: Player | undefined = source?.players[0];
  const command = useCommand(player);
  const act = (key: string): boolean => {
    if (!source || !player) return false;
    const { element, can } = player;
    const allowed = (feature: keyof Player['can']) => can[feature].status === 'supported';
    const speed = (by: number) => {
      const next = Math.min(PLAYBACK_RATE.max, Math.max(PLAYBACK_RATE.min, roundRate(element.rate + by)));
      return allowed('rate') && command('rate', next);
    };
    const skip = (by: number) => allowed('seek') && command('skip', by * settings.skipSeconds);
    const actions: Record<string, () => unknown> = {
      k: () => {
        const action = isPlaying(element) ? 'pause' : 'play';
        return allowed(action) && command(action);
      },
      j: () => skip(-1),
      l: () => skip(1),
      ',': () => allowed('frame') && command('frame', -1),
      '.': () => allowed('frame') && command('frame', 1),
      '[': () => speed(-0.1),
      ']': () => speed(0.1),
      '1': () => allowed('rate') && command('rate', 1),
      a: () => allowed('range') && command('mark-start'),
      b: () => allowed('range') && command('mark-end'),
      r: () => allowed('loop') && command('loop', element.loop ? 0 : 1),
      s: () => {
        const button = document.querySelector<HTMLButtonElement>(
          `[data-bookmark-player="${CSS.escape(playerKey(player))}"] button`,
        );
        if (!allowed('bookmark') || !button || button.getAttribute('aria-disabled') === 'true') return false;
        button.click();
      },
      m: () => send('tab.mute', { tabId: source.tabId, muted: !source.muted }),
      p: () => allowed('pip') && command('pip'),
    };
    const alias: Record<string, string> = { ' ': 'k', ArrowLeft: 'j', ArrowRight: 'l' };
    const action = actions[alias[key] ?? key.toLowerCase()];
    if (!action) return false;
    return action() !== false;
  };
  const latest = useRef(act);
  useEffect(() => {
    latest.current = act;
  });
  useEffect(() => {
    if (!settings.playbackKeys) return;
    const onKey = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.shiftKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      )
        return;
      if (takesKey(event.target, event.key)) return;
      // Holding a key down repeats skips and frames. Anything that switches must not flicker.
      if (event.repeat && !/^([jl,.[\]]|Arrow(Left|Right))$/i.test(event.key)) return;
      if (latest.current(event.key)) event.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [settings.playbackKeys]);
}
