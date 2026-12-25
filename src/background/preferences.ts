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

/** The single writer of user preferences, and of the profiles and site settings the user chose to keep. */
export class Preferences {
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

  /** Defaults for everything, and no sites. Profiles are the user's own work and stay. */
  async reset(): Promise<Settings> {
    await this.update(DEFAULT_SETTINGS);
    await this.change((l) => ({ ...l, sites: [] }));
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
