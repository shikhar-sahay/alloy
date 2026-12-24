import type { Page } from '@playwright/test';
import { expect, test, type Alloy } from './support/alloy.ts';

test.use({ allSites: true });

/** Null while the page is being replaced. */
const title = (page: Page) => page.evaluate(() => navigator.mediaSession.metadata?.title).catch(() => null);
const commands = (page: Page) => page.evaluate(() => (window as { commands?: number }).commands ?? 0);

async function turnOn(alloy: Alloy): Promise<Page> {
  const panel = await alloy.panel('Settings');
  await panel.getByRole('switch', { name: 'Previous and next' }).click();
  await expect
    .poll(() => panel.evaluate(() => chrome.scripting.getRegisteredContentScripts().then((s) => s.length)))
    .toBe(2);
  return alloy.panel('Overview');
}
const next = (panel: Page) => panel.getByRole('button', { name: 'Next track' });
const previous = (panel: Page) => panel.getByRole('button', { name: 'Previous track' });

test('nothing runs in the page’s own world until the user turns track buttons on', async ({ alloy }) => {
  const page = await alloy.open('tracks.html');
  const native = () =>
    page.evaluate(() => MediaSession.prototype.setActionHandler.toString().includes('[native code]'));
  expect(await native()).toBe(true);
  const panel = await alloy.panel('Overview');
  await expect(panel.getByRole('button', { name: /^Play Item 1/ })).toBeVisible();
  await expect(next(panel)).toHaveCount(0);
  await turnOn(alloy);
  await page.reload();
  expect(await native()).toBe(false);
  await expect(next(panel)).toBeVisible();
  await alloy.panel('Settings');
  await panel.getByRole('switch', { name: 'Previous and next' }).click();
  await alloy.panel('Overview');
  await expect(next(panel)).toHaveCount(0);
  await page.reload();
  expect(await native()).toBe(true);
});

test('next and previous run the site’s own commands and follow the queue', async ({ alloy }) => {
  const panel = await turnOn(alloy);
  const page = await alloy.open('tracks.html');
  await expect(next(panel)).toBeEnabled();
  await expect(previous(panel)).toHaveAttribute('aria-disabled', 'true');
  await next(panel).click();
  await expect.poll(() => title(page)).toBe('Item 2');
  await expect(panel.getByRole('heading', { name: 'Item 2' })).toBeVisible();
  await expect(previous(panel)).not.toHaveAttribute('aria-disabled', 'true');
  await panel
    .getByRole('region', { name: 'Now playing' })
    .screenshot({ path: 'test-results/screens/tracks.png' });
  await next(panel).click();
  await expect.poll(() => title(page)).toBe('Item 3');
  await expect(next(panel)).toHaveAttribute('aria-disabled', 'true');
  await previous(panel).click();
  await expect.poll(() => title(page)).toBe('Item 2');
  expect(await commands(page)).toBe(3);
  await expect(panel.getByRole('alert')).toBeEmpty();
});

test('pressing next twice in a hurry moves two items', async ({ alloy }) => {
  const panel = await turnOn(alloy);
  const page = await alloy.open('tracks.html');
  await next(panel).click();
  await next(panel).click();
  await expect.poll(() => title(page)).toBe('Item 3');
  await expect(panel.getByRole('alert')).toBeEmpty();
});

test('a site that opens a page for each item counts as changed', async ({ alloy }) => {
  const panel = await turnOn(alloy);
  const page = await alloy.open('tracks.html?pages');
  await next(panel).click();
  await expect.poll(() => title(page)).toBe('Item 2');
  await expect(panel.getByRole('heading', { name: 'Item 2' })).toBeVisible();
  await expect(panel.getByRole('alert')).toBeEmpty();
});

test('a command the site ignores is reported, and a site without commands has no buttons', async ({
  alloy,
}) => {
  const panel = await turnOn(alloy);
  const page = await alloy.open('tracks.html?stuck');
  await next(panel).click();
  await expect(panel.getByText('The site did not change track.')).toBeVisible();
  expect(await commands(page)).toBe(1);
  await page.goto(page.url().replace('stuck', 'cosmetic'));
  await next(panel).click();
  await expect.poll(() => commands(page)).toBe(1);
  await expect(panel.getByText('The site did not change track.')).toBeVisible();
  await page.goto(page.url().replace('cosmetic', 'plain'));
  await expect(panel.getByRole('button', { name: /^Play Item 1/ })).toBeVisible();
  await expect(next(panel)).toHaveCount(0);
});

test('a page that abuses the events reaches nothing outside itself', async ({ alloy }) => {
  const panel = await turnOn(alloy);
  const victim = await alloy.open('tracks.html');
  const hostile = await alloy.open('tracks.html');
  await hostile.evaluate(() => {
    const send = (name: string, detail: unknown) => document.dispatchEvent(new CustomEvent(name, { detail }));
    for (const detail of [
      'nexttrack',
      'pause',
      '__proto__',
      { action: 'nexttrack' },
      null,
      'x'.repeat(1e6),
    ]) {
      send('alloy:track', detail);
      send('alloy:tracks', detail);
    }
  });
  // It ran its own handler once, which it could always do.
  expect(await commands(hostile)).toBe(1);
  expect(await commands(victim)).toBe(0);
  const { tabs } = await alloy.state();
  for (const t of tabs)
    for (const f of t.frames) {
      expect(Object.keys(f.tracks).sort()).toEqual(['next', 'previous']);
      expect(JSON.stringify(f).length).toBeLessThan(3000);
    }
  await expect(panel.getByRole('alert')).toBeEmpty();
});
