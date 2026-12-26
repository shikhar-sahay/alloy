// Two passes: extension pages and the worker share ES module chunks, while the page scripts have to be
// classic scripts because chrome.scripting cannot inject modules. The audio worklet is one file for the same
// kind of reason: the audio thread loads it by address, on its own.
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { build, type InlineConfig } from 'vite';
import { manifest } from '../src/manifest.ts';

const root = resolve(import.meta.dirname, '../src');
const outDir = resolve(import.meta.dirname, '../dist');
const watch = process.argv.includes('--watch') ? {} : null;
rmSync(outDir, { recursive: true, force: true });

const shared: InlineConfig = { root, configFile: false, publicDir: false, logLevel: 'warn' };
const target = 'chrome116';

await build({
  ...shared,
  plugins: [react()],
  build: {
    outDir,
    target,
    watch,
    emptyOutDir: false,
    modulePreload: { polyfill: false },
    rolldownOptions: {
      input: {
        popup: resolve(root, 'popup.html'),
        sidepanel: resolve(root, 'sidepanel.html'),
        floating: resolve(root, 'floating.html'),
        offscreen: resolve(root, 'offscreen.html'),
        background: resolve(root, 'background/index.ts'),
      },
      output: { entryFileNames: '[name].js', chunkFileNames: 'assets/[name]-[hash].js' },
    },
  },
});

for (const [name, entry] of [
  ['agent', 'content/agent.ts'],
  ['tracks', 'content/tracks.ts'],
  ['worklet', 'offscreen/worklet.ts'],
] as const) {
  await build({
    ...shared,
    build: {
      outDir,
      target,
      watch,
      emptyOutDir: false,
      lib: {
        entry: resolve(root, entry),
        formats: ['iife'],
        // An exported name would become a page global. Neither script exports anything.
        name: `alloy_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}

writeFileSync(resolve(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
const bundled = ['react', 'react-dom', 'scheduler', 'lucide-react'].map((name) => {
  const text = readFileSync(resolve(root, '../node_modules', name, 'LICENSE'), 'utf8');
  return `${name}\n\n${text.trim()}\n`;
});
writeFileSync(resolve(outDir, 'THIRD_PARTY_NOTICES.txt'), bundled.join('\n---\n\n'));
cpSync(resolve(root, 'public'), outDir, { recursive: true });
console.log(`Built Alloy ${manifest.version} in dist/`);
