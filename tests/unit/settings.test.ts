import { expect, test } from 'vitest';
import {
  DEFAULT_SETTINGS,
  isSettingsPatch,
  migrate,
  parseSettings,
  serializeSettings,
} from '../../src/core/settings.ts';

test('nothing stored gives the defaults', () => {
  for (const raw of [undefined, null, 'x', 4, []]) expect(parseSettings(raw)).toEqual(DEFAULT_SETTINGS);
});

test('settings survive a round trip', () => {
  const custom = { ...DEFAULT_SETTINGS, theme: 'light' as const, startVolume: 0.5, skipSeconds: 30 as const };
  expect(parseSettings(JSON.parse(JSON.stringify(serializeSettings(custom))))).toEqual(custom);
});

test('a damaged field is replaced and the rest is kept', () => {
  const stored = {
    version: 1,
    theme: 'light',
    startVolume: 9,
    masterVolume: 'loud',
    skipSeconds: 15,
    junk: true,
  };
  expect(parseSettings(stored)).toEqual({ ...DEFAULT_SETTINGS, theme: 'light', skipSeconds: 15 });
});

test('migrations run in order, once each, up to the current version', () => {
  const steps = {
    1: (s: Record<string, unknown>) => ({ ...s, trail: `${String(s.trail)}a` }),
    2: (s: Record<string, unknown>) => ({ ...s, trail: `${String(s.trail)}b` }),
  };
  expect(migrate({ version: 1, trail: '' }, steps, 3)).toEqual({ version: 3, trail: 'ab' });
  expect(migrate({ version: 2, trail: '' }, steps, 3)).toEqual({ version: 3, trail: 'b' });
  expect(migrate({ version: 3, trail: '' }, steps, 3)).toEqual({ version: 3, trail: '' });
});

test('settings from a newer version still load what this version understands', () => {
  expect(parseSettings({ version: 99, theme: 'system', future: 1 })).toEqual({
    ...DEFAULT_SETTINGS,
    theme: 'system',
  });
});

test('patches reject unknown keys and unsafe levels', () => {
  expect(isSettingsPatch({ theme: 'dark' })).toBe(true);
  expect(isSettingsPatch({})).toBe(true);
  expect(isSettingsPatch({ masterVolume: 2 })).toBe(false);
  expect(isSettingsPatch({ telemetry: true })).toBe(false);
});

test('artwork defaults on and saved artwork choices survive the v1 migration', () => {
  expect(DEFAULT_SETTINGS.loadArtwork).toBe(true);
  expect(parseSettings({ version: 1, theme: 'light' }).loadArtwork).toBe(true);
  for (const loadArtwork of [false, true]) {
    const stored = { version: 1, loadArtwork, theme: 'light' };
    expect(migrate(stored)).toEqual({ ...stored, version: 2 });
    expect(parseSettings(stored).loadArtwork).toBe(loadArtwork);
  }
});
