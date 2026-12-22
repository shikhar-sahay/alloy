import {
  DEFAULT_SETTINGS,
  parseSettings,
  serializeSettings,
  SETTINGS_KEY,
  type Settings,
  type SettingsPatch,
} from '../core/settings.ts';

/** The single writer of user preferences. */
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

  async reset(): Promise<Settings> {
    await this.update(DEFAULT_SETTINGS);
    return DEFAULT_SETTINGS;
  }

  private write(settings: Settings): Promise<void> {
    return chrome.storage.local.set({ [SETTINGS_KEY]: serializeSettings(settings) });
  }
}
