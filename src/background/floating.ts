import { AlloyError } from '../core/errors.ts';

const PAGE = 'floating.html';
const SIZE = { width: 360, height: 268 };

/**
 * The small window with playback controls. There is one. Chrome's list of open extension pages says whether it
 * exists, so nothing has to be remembered and a restarted worker cannot open a second one.
 */
export class FloatingWindow {
  private queue: Promise<unknown> = Promise.resolve();

  open(tabId: number): Promise<void> {
    const run = this.queue.then(async () => {
      const source = await chrome.tabs.get(tabId).catch(() => null);
      if (!source) throw new AlloyError('stale-target');
      const url = `${chrome.runtime.getURL(PAGE)}?tab=${tabId}`;
      const open = await this.find();
      if (!(await chrome.tabs.get(tabId).catch(() => null))) throw new AlloyError('stale-target');
      if (open) {
        if (open.url !== url) await chrome.tabs.update(open.tabId, { url });
        await chrome.windows.update(open.windowId, { focused: true });
      } else await chrome.windows.create({ url, type: 'popup', ...SIZE });
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async find(): Promise<{ tabId: number; windowId: number; url: string | undefined } | null> {
    const pages = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.TAB] });
    const page = pages.find((c) => c.documentUrl?.split('?')[0] === chrome.runtime.getURL(PAGE));
    return page ? { tabId: page.tabId, windowId: page.windowId, url: page.documentUrl } : null;
  }
}
