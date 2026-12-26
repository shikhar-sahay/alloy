import { isRecord } from '../core/validate.ts';
import { AlloyError } from '../core/errors.ts';
import {
  DEFAULT_SETTINGS,
  parseSettings,
  serializeSettings,
  SETTINGS_KEY,
  type Settings,
  type SettingsPatch,
} from '../core/settings.ts';
import {
  isNewerPlayback,
  MAX_BOOKMARKS,
  MAX_PLAYBACK_SITES,
  parsePlayback,
  PLAYBACK_KEY,
  serializePlayback,
  type Bookmark,
  type PlaybackLibrary,
  type PlaybackProfile,
  type ProfilePart,
} from '../core/playback.ts';
import {
  cleanName,
  freeName,
  LIBRARY_KEY,
  MAX_PROFILES,
  MAX_SITES,
  parseLibrary,
  PRESETS,
  sameName,
  serializeLibrary,
  type Library,
  type SharedProfile,
  type SiteSound,
  type Tone,
} from '../core/sound.ts';

type Change = (library: Library) => Library | Promise<Library>;

/** The single writer of user preferences, and of everything the user chose to keep: profiles, sites, bookmarks. */
export class Preferences {
  playbackRevision = 0;
  private queue: Promise<unknown> = Promise.resolve();

  async read(): Promise<Settings> {
    const stored = await chrome.storage.local.get(SETTINGS_KEY);
    return parseSettings(stored[SETTINGS_KEY]);
  }

  update(patch: SettingsPatch): Promise<Settings> {
    const run = this.queue.then(async () => {
      const next = { ...(await this.read()), ...patch };
      await this.write(next);
      return next;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Defaults for everything, and no sites. Profiles and bookmarks are the user's own work and stay. */
  async reset(): Promise<Settings> {
    await Promise.all([
      this.update(DEFAULT_SETTINGS),
      this.change((l) => ({ ...l, sites: [] })),
      this.changePlayback((l) => ({ ...l, sites: [] })),
    ]);
    return DEFAULT_SETTINGS;
  }

  async library(): Promise<Library> {
    const stored = await chrome.storage.local.get(LIBRARY_KEY);
    return parseLibrary(stored[LIBRARY_KEY]);
  }

  async saveProfile(id: string | null, wanted: string, tone: Tone): Promise<string> {
    const name = cleanName(wanted);
    if (!name) throw new AlloyError('name-invalid');
    const key = id ?? crypto.randomUUID();
    await this.change((l) => {
      if ([...PRESETS, ...l.profiles].some((p) => p.id !== key && sameName(p.name, name)))
        throw new AlloyError('name-taken');
      const saved = { id: key, name, tone };
      if (id !== null) {
        if (!l.profiles.some((p) => p.id === id)) throw new AlloyError('no-profile');
        return { ...l, profiles: l.profiles.map((p) => (p.id === id ? saved : p)) };
      }
      if (l.profiles.length >= MAX_PROFILES) throw new AlloyError('too-many');
      return { ...l, profiles: [...l.profiles, saved] };
    });
    return key;
  }

  /** Tabs and sites that use its curve keep the curve. It only loses its name. */
  deleteProfile(id: string): Promise<void> {
    return this.change((l) => ({ ...l, profiles: l.profiles.filter((p) => p.id !== id) }));
  }

  /** Adds what fits, renames duplicates, and says how many came in. Nothing existing is replaced. */
  async importProfiles(profiles: readonly SharedProfile[]): Promise<{ added: number }> {
    let added = 0;
    await this.change((l) => {
      const all = [...l.profiles];
      for (const { name, tone } of profiles.slice(0, MAX_PROFILES - all.length)) {
        const taken = [...PRESETS, ...all].map((p) => p.name);
        all.push({ id: crypto.randomUUID(), name: freeName(name, taken), tone });
      }
      added = all.length - l.profiles.length;
      if (added === 0 && profiles.length > 0) throw new AlloyError('too-many');
      return { ...l, profiles: all };
    });
    return { added };
  }

  /** Asks for the site at its turn to write, not when the request came in, because a tab can move on meanwhile. */
  saveSite(current: () => Promise<SiteSound>): Promise<void> {
    return this.change(async (l) => {
      const site = await current();
      const others = l.sites.filter((s) => s.origin !== site.origin);
      if (others.length >= MAX_SITES) throw new AlloyError('too-many');
      return { ...l, sites: [site, ...others] };
    });
  }

  forgetSite(origin: string): Promise<void> {
    return this.change((l) => ({ ...l, sites: l.sites.filter((s) => s.origin !== origin) }));
  }

  async playback(): Promise<PlaybackLibrary> {
    const stored = await chrome.storage.local.get(PLAYBACK_KEY);
    return parsePlayback(stored[PLAYBACK_KEY]);
  }

  async settledPlayback(): Promise<PlaybackLibrary> {
    await this.queue;
    return this.playback();
  }

  migratePlayback(): Promise<void> {
    const run = this.queue.then(async () => {
      const stored = (await chrome.storage.local.get(PLAYBACK_KEY))[PLAYBACK_KEY];
      if (isRecord(stored) && stored.version === 1)
        await chrome.storage.local.set({ [PLAYBACK_KEY]: serializePlayback(parsePlayback(stored)) });
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Like saveSite, asks at its turn to write. Parts that are not named stay as they are. */
  keepPlayback(current: () => Promise<{ origin: string } & Partial<PlaybackProfile>>): Promise<void> {
    return this.changePlayback(async (l) => {
      const { origin, ...change } = await current();
      const known = l.sites.find((s) => s.origin === origin);
      const others = l.sites.filter((s) => s !== known);
      if (others.length >= MAX_PLAYBACK_SITES) throw new AlloyError('too-many');
      const site = { rate: null, pitch: null, look: null, ...known, ...change, origin };
      return { ...l, sites: [site, ...others] };
    });
  }

  forgetPlayback(origin: string, part: ProfilePart | null): Promise<void> {
    return this.changePlayback((l) => ({
      ...l,
      sites: l.sites.flatMap((s) => {
        if (s.origin !== origin) return [s];
        if (part === null) return [];
        const left = part === 'speed' ? { ...s, rate: null, pitch: null } : { ...s, look: null };
        return left.rate === null && left.look === null ? [] : [left];
      }),
    }));
  }

  addBookmark(current: () => Promise<Bookmark>): Promise<void> {
    return this.changePlayback(async (l) => {
      // Never drops an old one to make room. The user decides what goes.
      if (l.bookmarks.length >= MAX_BOOKMARKS) throw new AlloyError('too-many');
      return { ...l, bookmarks: [await current(), ...l.bookmarks] };
    });
  }

  /** One bookmark, or with null all of them. */
  deleteBookmark(id: string | null): Promise<void> {
    return this.changePlayback((l) => ({
      ...l,
      bookmarks: id === null ? [] : l.bookmarks.filter((b) => b.id !== id),
    }));
  }

  private changePlayback(
    change: (library: PlaybackLibrary) => PlaybackLibrary | Promise<PlaybackLibrary>,
  ): Promise<void> {
    this.playbackRevision++;
    const run = this.queue.then(async () => {
      const stored = (await chrome.storage.local.get(PLAYBACK_KEY))[PLAYBACK_KEY];
      // Bookmarks are the user's own work. A newer version's record is not replaced by what this one can read.
      if (isNewerPlayback(stored)) throw new AlloyError('internal', 'Written by a newer version');
      const next = await change(parsePlayback(stored));
      await chrome.storage.local.set({ [PLAYBACK_KEY]: serializePlayback(next) });
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private change(change: Change): Promise<void> {
    const run = this.queue.then(async () => {
      const next = await change(await this.library());
      await chrome.storage.local.set({ [LIBRARY_KEY]: serializeLibrary(next) });
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private write(settings: Settings): Promise<void> {
    return chrome.storage.local.set({ [SETTINGS_KEY]: serializeSettings(settings) });
  }
}
