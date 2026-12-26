// Reads a video on a fixture page, and asks the worker for things as a view would.
import { expect, type Page } from '@playwright/test';
import type { MediaAction } from '../../../src/core/model.ts';
import type { Alloy } from './alloy.ts';

export const film = (page: Page) => page.locator('video');
type Known = 'currentTime' | 'duration' | 'playbackRate' | 'paused' | 'ended' | 'loop' | 'preservesPitch';
export const get = <K extends Known>(page: Page, key: K) =>
  film(page).evaluate((v, k) => (v as HTMLVideoElement)[k], key) as Promise<HTMLVideoElement[K]>;
/** The number burned into the frame on screen, which no clock can fake. */
export const shown = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { shown: () => number }).shown());
export async function player(alloy: Alloy, tab: Page) {
  const tabTitle = await tab.title();
  const find = async () => {
    const t = (await alloy.state()).tabs.find((x) => x.title === tabTitle);
    const f = t?.frames[0];
    const e = f?.elements[0];
    return t && f && e
      ? { target: { tabId: t.tabId, documentId: f.documentId, mediaId: e.mediaId }, e }
      : null;
  };
  await expect.poll(async () => (await find())?.e.seekable.length).toBe(1);
  const found = await find();
  if (!found) throw new Error('The player went away');
  return found;
}
/** The request a view would send, from a real extension page. */
export async function send(alloy: Alloy, type: string, params: object): Promise<string | true> {
  const panel = await alloy.panel();
  const reply = await panel.evaluate(
    ([t, p]) =>
      chrome.runtime.sendMessage<unknown, { ok: boolean; code?: string }>({
        to: 'worker',
        type: t,
        params: p,
      }),
    [type, params] as const,
  );
  return reply.ok ? true : (reply.code ?? 'unknown');
}
export const command = (alloy: Alloy, target: object, action: MediaAction, value: number | null = null) =>
  send(alloy, 'media.command', { target, action, value });

/** Watches the player from inside the page, at every frame the screen draws. */
export const watch = (page: Page) =>
  film(page).evaluate((v: HTMLVideoElement) => {
    const seen = { max: 0, min: Infinity, jumps: 0 };
    let last = v.currentTime;
    const tick = () => {
      const now = v.currentTime;
      seen.max = Math.max(seen.max, now);
      seen.min = Math.min(seen.min, now);
      if (now < last - 0.2) seen.jumps++;
      last = now;
      requestAnimationFrame(tick);
    };
    tick();
    (globalThis as unknown as { seen: typeof seen }).seen = seen;
  });
export const seen = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { seen: { max: number; min: number; jumps: number } }).seen);
export const play = (page: Page) =>
  film(page).evaluate((v: HTMLVideoElement) => {
    v.muted = true;
    return v.play();
  });
