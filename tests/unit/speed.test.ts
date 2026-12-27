import { describe, expect, test } from 'vitest';
import {
  actionFor,
  DEFAULT_SPEED_OVERLAY,
  formatSpeed,
  isSpeedOverlay,
  keyName,
  readSpeed,
  stepRate,
} from '../../src/core/speed.ts';
import { DEFAULT_SETTINGS, isSettingsPatch, parseSettings } from '../../src/core/settings.ts';

const overlay = (change: object) => ({ ...DEFAULT_SPEED_OVERLAY, ...change });
const keys = (change: object) => overlay({ keys: { ...DEFAULT_SPEED_OVERLAY.keys, ...change } });

describe('the speed control', () => {
  test('steps stay inside what Chrome plays, and do not collect rounding errors', () => {
    let rate = 1;
    for (let i = 0; i < 10; i++) rate = stepRate(rate, 0.1);
    expect(rate).toBe(2);
    for (let i = 0; i < 40; i++) rate = stepRate(rate, -0.1);
    expect(rate).toBe(0.1);
    expect(stepRate(15.9, 0.5)).toBe(16);
    expect(stepRate(1.37, 0.1)).toBe(1.47);
  });

  test('a typed speed is read or refused, never guessed', () => {
    for (const [typed, value] of [
      ['1.5', 1.5],
      [' 2x ', 2],
      ['0,75×', 0.75],
      ['16', 16],
      ['0.1', 0.1],
    ] as const)
      expect(readSpeed(typed), typed).toBe(value);
    for (const typed of ['', ' ', '0', '0.09', '16.1', '-1', 'fast', '1.2.3', 'Infinity', 'NaN'])
      expect(readSpeed(typed), typed).toBeNull();
    expect(formatSpeed(1)).toBe('1.00×');
    expect(formatSpeed(0.1)).toBe('0.10×');
  });

  test('keys are found by what they type, and by their place where the layout types other letters', () => {
    expect(actionFor(DEFAULT_SPEED_OVERLAY, keyName({ key: 'D', code: 'KeyD' }))).toBe('faster');
    // Dvorak types an e on the key that is a D elsewhere.
    expect(actionFor(DEFAULT_SPEED_OVERLAY, keyName({ key: 'e', code: 'KeyD' }))).toBeUndefined();
    // Russian has no Latin letters, so the place counts.
    expect(actionFor(DEFAULT_SPEED_OVERLAY, keyName({ key: 'в', code: 'KeyD' }))).toBe('faster');
    expect(keyName({ key: 'Enter', code: 'Enter' })).toBe('');
    expect(actionFor(keys({ toggle: null }), keyName({ key: 'Enter', code: 'Enter' }))).toBeUndefined();
    expect(actionFor(overlay({ keysOn: false }), 'd')).toBeUndefined();
  });

  test('only complete and usable settings are accepted', () => {
    expect(isSpeedOverlay(DEFAULT_SPEED_OVERLAY)).toBe(true);
    expect(isSpeedOverlay(keys({ toggle: null, reset: null }))).toBe(true);
    for (const wrong of [
      keys({ slower: 'd' }),
      keys({ slower: ' ' }),
      keys({ slower: 'Enter' }),
      keys({ slower: undefined }),
      keys({ extra: 'x' }),
      overlay({ step: 0.2 }),
      overlay({ opacity: 0 }),
      overlay({ corner: 'middle' }),
      overlay({ more: 1 }),
    ]) {
      expect(isSpeedOverlay(wrong), JSON.stringify(wrong)).toBe(false);
      expect(isSettingsPatch({ speedOverlay: wrong })).toBe(false);
    }
  });

  test('settings from an older version get the default, and a damaged entry does not cost the others', () => {
    expect(parseSettings({ version: 1, theme: 'light' })).toMatchObject({
      theme: 'light',
      speedOverlay: DEFAULT_SPEED_OVERLAY,
    });
    expect(parseSettings({ version: 1, theme: 'light', speedOverlay: { on: 'yes' } })).toMatchObject({
      theme: 'light',
      speedOverlay: DEFAULT_SETTINGS.speedOverlay,
    });
  });
});
