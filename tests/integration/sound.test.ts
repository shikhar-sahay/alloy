import { beforeEach, expect, test, vi } from 'vitest';
import type { AlloyState } from '../../src/core/model.ts';
import { DEFAULT_SETTINGS } from '../../src/core/settings.ts';
import { FLAT, NEUTRAL, PRESETS, type Library, type Tone } from '../../src/core/sound.ts';
import { createChrome } from './fake-chrome.ts';

let fake: ReturnType<typeof createChrome>;
async function startWorker() {
  fake.endWorker();
  vi.resetModules();
  await import('../../src/background/index.ts');
}
const state = () => fake.session.data.state as AlloyState;
const session = (tabId: number) => state().sessions.find((s) => s.tabId === tabId);
const settled = (check: () => void) => vi.waitFor(check, { timeout: 1000, interval: 5 });
const library = () => fake.local.data.sound as Library;
const heard = (tabId: number) => {
  const c = fake.audio()?.get(tabId);
  return c && [c.volume, c.muted, c.duck];
};
const ducks = () => [...(fake.audio()?.values() ?? [])].map((c) => c.duck);
const warm = PRESETS[3]?.tone ?? FLAT;

beforeEach(async () => {
  fake = createChrome();
  vi.stubGlobal('chrome', fake.chrome);
  await startWorker();
});

async function manage(...ids: number[]) {
  for (const tabId of ids) fake.addTab(tabId, { invoked: true, audible: true });
  await fake.send('state.refresh');
  for (const tabId of ids) expect(await fake.send('capture.start', { tabId })).toMatchObject({ ok: true });
}
/** What Chrome says when a tab starts or stops making sound. */
function audible(tabId: number, on: boolean) {
  fake.tab(tabId).audible = on;
  fake.events.onUpdated.emit(
    tabId,
    { audible: on },
    {
      ...fake.tab(tabId),
      id: tabId,
    },
  );
}

// Processing

test('sound belongs to one tab, and changes only what was named', async () => {
  await manage(1, 2);
  await fake.send('tab.sound', { tabId: 1, change: { tone: warm, profile: 'warm' } });
  await fake.send('tab.sound', { tabId: 1, change: { mono: true } });
  expect(fake.audio()?.get(1)?.processing).toEqual({ ...NEUTRAL, tone: warm, profile: 'warm', mono: true });
  expect(fake.audio()?.get(2)?.processing).toEqual(NEUTRAL);
  expect(session(1)?.processing).toEqual(fake.audio()?.get(1)?.processing);
});

test('changes sent at the same moment are all kept', async () => {
  await manage(1);
  await Promise.all([
    fake.send('tab.sound', { tabId: 1, change: { mono: true } }),
    fake.send('tab.sound', { tabId: 1, change: { balance: 0.5 } }),
    fake.send('tab.sound', { tabId: 1, change: { normalize: true } }),
  ]);
  expect(fake.audio()?.get(1)?.processing).toMatchObject({ mono: true, balance: 0.5, normalize: true });
});

test('impossible values and unmanaged tabs are refused', async () => {
  await manage(1);
  for (const change of [{ balance: 3 }, { gain: 2 }, { tone: { ...FLAT, bass: 40 } }])
    expect(await fake.send('tab.sound', { tabId: 1, change })).toMatchObject({ code: 'invalid-message' });
  expect(await fake.send('tab.volume', { tabId: 1, volume: 1.01 })).toMatchObject({ ok: false });
  expect(await fake.send('tab.sound', { tabId: 9, change: { mono: true } })).toMatchObject({
    code: 'not-captured',
  });
  expect(fake.audio()?.get(1)?.processing).toEqual(NEUTRAL);
});

test('the whole mix has its own tone, level and fade', async () => {
  await manage(1);
  const masterSound = { tone: warm, profile: 'warm', bypass: false };
  await fake.send('settings.update', { masterSound });
  await fake.send('settings.update', { masterVolume: 0.5 });
  await fake.send('settings.update', { fadeSeconds: 1 });
  expect(fake.mix()).toEqual({ level: 0.5, sound: masterSound, fade: 1 });
  expect(fake.audio()?.get(1)?.processing).toEqual(NEUTRAL);
  await fake.send('settings.reset');
  expect(fake.mix()).toEqual({ level: 1, sound: DEFAULT_SETTINGS.masterSound, fade: 0.3 });
});

test('a restarted worker reads sound and focus back, and repeats nothing', async () => {
  await manage(1, 2);
  await fake.send('tab.sound', { tabId: 2, change: { tone: warm, profile: 'warm' } });
  await fake.send('focus.set', { tabId: 1 });
  const before = structuredClone([...(fake.audio()?.values() ?? [])]);
  await startWorker();
  await fake.send('state.refresh');
  expect([...(fake.audio()?.values() ?? [])]).toEqual(before);
  expect(state().focus).toBe(1);
  expect(session(2)).toMatchObject({ duck: 0.2, processing: { profile: 'warm' } });
  await fake.send('focus.set', { tabId: null });
  expect(ducks()).toEqual([1, 1]);
});

// Focus and ducking

test('focus turns only the other managed tabs down, and gives back exactly that', async () => {
  await manage(1, 2, 3);
  fake.addTab(4, { audible: true });
  await fake.send('state.refresh');
  await fake.send('tab.volume', { tabId: 2, volume: 0.6 });
  await fake.send('focus.set', { tabId: 1 });
  expect([heard(1), heard(2), heard(3)]).toEqual([
    [1, false, 1],
    [0.6, false, 0.2],
    [1, false, 0.2],
  ]);
  // Volume moved meanwhile is the user's, and stays.
  await fake.send('tab.volume', { tabId: 2, volume: 0.9 });
  await fake.send('focus.set', { tabId: null });
  expect(heard(2)).toEqual([0.9, false, 1]);
  expect([1, 2, 3, 4].map((id) => fake.tab(id).mutedInfo.muted)).toEqual([false, false, false, false]);
  expect(session(4)).toBeUndefined();
});

test('focus moves between tabs, and its strength can change while it holds', async () => {
  await manage(1, 2, 3);
  await fake.send('focus.set', { tabId: 1 });
  await fake.send('focus.set', { tabId: 2 });
  expect(ducks()).toEqual([0.2, 1, 0.2]);
  await fake.send('settings.update', { duckLevel: 0 });
  expect(ducks()).toEqual([0, 1, 0]);
  // Silence by focus is still not a mute.
  expect(session(1)?.muted).toBe(false);
  await fake.send('settings.update', { duckLevel: 1 });
  expect(ducks()).toEqual([1, 1, 1]);
});

test('no owner undoes another: user mute, group mute and focus overlap in every order', async () => {
  await manage(1, 2, 3);
  await fake.send('tab.mute', { tabId: 2, muted: true });
  await fake.send('focus.set', { tabId: 1 });
  await fake.send('group.mute', { tabIds: [2, 3], muted: true });
  expect([heard(2), heard(3)]).toEqual([
    [1, true, 0.2],
    [1, true, 0.2],
  ]);
  await fake.send('focus.set', { tabId: null });
  expect([heard(2), heard(3)]).toEqual([
    [1, true, 1],
    [1, true, 1],
  ]);
  await fake.send('group.mute', { tabIds: [2, 3], muted: false });
  expect([heard(2), heard(3)]).toEqual([
    [1, true, 1],
    [1, false, 1],
  ]);

  // The other way round: the mute goes while focus stays.
  await fake.send('group.mute', { tabIds: [3], muted: true });
  await fake.send('focus.set', { tabId: 1 });
  await fake.send('group.mute', { tabIds: [3], muted: false });
  expect(heard(3)).toEqual([1, false, 0.2]);
  await fake.chrome.tabs.update(2, { muted: false });
  await settled(() => expect(heard(2)).toEqual([1, false, 0.2]));
});

test('a tab in focus holds the others down only while it makes sound', async () => {
  await manage(1, 2);
  await fake.send('focus.set', { tabId: 1 });
  audible(1, false);
  await settled(() => expect(ducks()).toEqual([1, 1]));
  expect(state().focus).toBe(1);
  audible(1, true);
  await settled(() => expect(ducks()).toEqual([1, 0.2]));
  // Muting the tab in focus must not leave the user in silence.
  await fake.send('tab.mute', { tabId: 1, muted: true });
  await settled(() => expect(ducks()).toEqual([1, 1]));
  await fake.send('tab.mute', { tabId: 1, muted: false });
  await settled(() => expect(ducks()).toEqual([1, 0.2]));
});

test.each<[string, () => unknown]>([
  ['is closed', () => fake.closeTab(1)],
  ['leaves its site', () => fake.navigate(1, 'https://elsewhere.test/')],
  ['stops volume control', () => fake.send('capture.stop', { tabId: 1 })],
  [
    'loses its audio',
    () => {
      // The audio page lets go first, and then says so.
      fake.audio()?.delete(1);
      return fake.send('audio.ended', { tabId: 1 }, 'offscreen.html');
    },
  ],
])('focus ends when its tab %s', async (_, end) => {
  await manage(1, 2);
  await fake.send('focus.set', { tabId: 1 });
  expect(heard(2)).toEqual([1, false, 0.2]);
  await end();
  await settled(() => expect(state().focus).toBeNull());
  await settled(() => expect(heard(2)).toEqual([1, false, 1]));
});

test('a tab that joins during focus starts turned down, and one that leaves is let go', async () => {
  await manage(1);
  await fake.send('focus.set', { tabId: 1 });
  await manage(2);
  expect(heard(2)).toEqual([1, false, 0.2]);
  await fake.send('capture.stop', { tabId: 2 });
  await manage(2);
  await fake.send('focus.set', { tabId: null });
  expect(heard(2)).toEqual([1, false, 1]);
});

test('focus needs a managed tab, and never starts capture', async () => {
  fake.addTab(1, { invoked: true, audible: true });
  await fake.send('state.refresh');
  expect(await fake.send('focus.set', { tabId: 1 })).toMatchObject({ code: 'not-captured' });
  expect(state().focus).toBeNull();
  expect(fake.audio()).toBeNull();
});

test('losing the audio page ends focus with everything else', async () => {
  await manage(1, 2);
  await fake.send('focus.set', { tabId: 1 });
  fake.loseAudioPage();
  await fake.send('state.refresh');
  await settled(() => expect(state()).toMatchObject({ sessions: [], focus: null }));
  await manage(2);
  expect(heard(2)).toEqual([1, false, 1]);
});

test('focus changes in quick succession end where the last one says', async () => {
  await manage(1, 2, 3);
  await Promise.all([1, 2, null, 3, 1, 3].map((tabId) => fake.send('focus.set', { tabId })));
  await settled(() => expect(ducks()).toEqual([0.2, 0.2, 1]));
});

// Profiles

const save = (name: string, tone: Tone = warm, id: string | null = null) =>
  fake.send('profile.save', { id, name, tone });

test('a profile is made, changed, renamed and deleted, and survives a restart', async () => {
  const { value: id } = await save('  Late   night ');
  expect(library().profiles).toEqual([{ id, name: 'Late night', tone: warm }]);
  await startWorker();
  const louder = { ...warm, bass: 3 };
  expect(await save('Late night', louder, id as string)).toMatchObject({ ok: true });
  expect(await save('Midnight', louder, id as string)).toMatchObject({ ok: true });
  expect(library().profiles).toEqual([{ id, name: 'Midnight', tone: louder }]);

  await manage(1);
  await fake.send('tab.sound', { tabId: 1, change: { tone: louder, profile: id as string } });
  await fake.send('profile.delete', { id });
  expect(library().profiles).toEqual([]);
  // The tab does not change under the listener because a name went away.
  expect(session(1)?.processing.tone).toEqual(louder);
  expect(await save('Midnight', louder, id as string)).toMatchObject({ code: 'no-profile' });
});

test('names must be usable and unique, built-in ones included', async () => {
  await save('Mine');
  for (const [name, code] of [
    ['mine', 'name-taken'],
    ['WARM', 'name-taken'],
    ['   ', 'name-invalid'],
    ['x'.repeat(41), 'name-invalid'],
  ] as const)
    expect(await save(name)).toMatchObject({ ok: false, code });
  expect(library().profiles).toHaveLength(1);
});

test('importing adds, renames duplicates, and stops at the limit', async () => {
  await save('Mine');
  const shared = (name: string) => ({ name, tone: warm });
  const reply = await fake.send('profile.import', {
    profiles: [shared('Mine'), shared('Warm'), shared('New')],
  });
  expect(reply.value).toEqual({ added: 3 });
  expect(library().profiles.map((p) => p.name)).toEqual(['Mine', 'Mine (2)', 'Warm (2)', 'New']);
  const many = Array.from({ length: 50 }, (_, i) => shared(`P${i}`));
  expect((await fake.send('profile.import', { profiles: many })).value).toEqual({ added: 46 });
  expect(await fake.send('profile.import', { profiles: [shared('More')] })).toMatchObject({
    code: 'too-many',
  });
  expect(await save('More')).toMatchObject({ code: 'too-many' });
  expect(
    await fake.send('profile.import', { profiles: [{ name: 'Bad', tone: { ...warm, bass: 99 } }] }),
  ).toMatchObject({ code: 'invalid-message' });
});

test('two changes to the library at once are both kept', async () => {
  await Promise.all(['A', 'B', 'C'].map((n) => save(n)));
  expect(library().profiles.map((p) => p.name)).toEqual(['A', 'B', 'C']);
});

// Sites

test('a remembered site gets its sound back, but only once the user turns control on', async () => {
  await manage(1, 2);
  await fake.send('tab.volume', { tabId: 1, volume: 0.4 });
  await fake.send('tab.sound', { tabId: 1, change: { tone: warm, profile: 'warm', mono: true } });
  await fake.send('site.save', { tabId: 1 });
  await fake.send('capture.stop', { tabId: 1 });
  await startWorker();
  await fake.send('state.refresh');
  fake.navigate(1, 'https://site1.test/again');
  await fake.send('state.refresh');
  expect(session(1)).toBeUndefined();
  await fake.send('capture.start', { tabId: 1 });
  expect(fake.audio()?.get(1)).toMatchObject({ volume: 0.4, processing: { profile: 'warm', mono: true } });
  // Another site is another matter.
  expect(fake.audio()?.get(2)).toMatchObject({ volume: 1, processing: NEUTRAL });

  await fake.send('site.forget', { origin: 'https://site1.test' });
  await fake.send('capture.stop', { tabId: 1 });
  await fake.send('capture.start', { tabId: 1 });
  expect(fake.audio()?.get(1)).toMatchObject({ volume: 1, processing: NEUTRAL });
});

test('nothing about a site is kept unasked, from Incognito, or after a reset', async () => {
  await manage(1);
  await fake.send('tab.sound', { tabId: 1, change: { mono: true } });
  await fake.send('capture.stop', { tabId: 1 });
  expect(JSON.stringify(fake.local.data)).not.toContain('site1');
  await manage(1);
  fake.tab(1).incognito = true;
  await fake.send('state.refresh');
  expect(await fake.send('site.save', { tabId: 1 })).toMatchObject({ code: 'incognito-site' });
  fake.tab(1).incognito = false;
  await fake.send('state.refresh');
  await fake.send('site.save', { tabId: 1 });
  await save('Mine');
  expect(library().sites).toHaveLength(1);
  await fake.send('settings.reset');
  expect(library().sites).toEqual([]);
  expect(library().profiles.map((p) => p.name)).toEqual(['Mine']);
});

test('only Alloy’s own views may ask for any of this', async () => {
  for (const type of ['tab.sound', 'focus.set', 'profile.save', 'profile.import', 'site.save'])
    expect(await fake.send(type, {}, 'offscreen.html')).toMatchObject({ code: 'not-allowed' });
});
