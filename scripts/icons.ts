// Renders the toolbar and store icons from two drawings. Run it after changing either: npm run icons
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const root = resolve(import.meta.dirname, '..');
const read = (name: string) => readFileSync(resolve(root, 'docs/assets/branding', name), 'utf8');
const browser = await chromium.launch();
const page = await browser.newPage();
for (const size of [16, 32, 48, 128]) {
  await page.setViewportSize({ width: size, height: size });
  const svg = read(size <= 32 ? 'icon-small.svg' : 'icon.svg');
  await page.setContent(
    `<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  writeFileSync(
    resolve(root, `src/public/icons/${size}.png`),
    await page.screenshot({ omitBackground: true }),
  );
}
await browser.close();
