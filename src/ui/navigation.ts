import { useEffect, useState } from 'react';
import { oneOf } from '../core/validate.ts';

export const VIEWS = ['overview', 'mixer', 'downloads', 'subtitles', 'settings'] as const;
export type View = (typeof VIEWS)[number];
const KEY = 'panelView';
const isView = oneOf(VIEWS);

/** Must be called directly from a click. */
export async function openPanel(windowId: number, view: View): Promise<void> {
  void chrome.storage.session.set({ [KEY]: view });
  await chrome.sidePanel.open({ windowId });
}

/** Which part of the side panel is showing. Kept for the browser session, and settable from the popup. */
export function usePanelView(): [View, (view: View) => void] {
  const [view, setView] = useState<View>('overview');
  useEffect(() => {
    const apply = (value: unknown) => {
      if (isView(value)) setView(value);
    };
    void chrome.storage.session.get(KEY).then((stored) => apply(stored[KEY]));
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>) =>
      apply(changes[KEY]?.newValue);
    chrome.storage.session.onChanged.addListener(onChanged);
    return () => chrome.storage.session.onChanged.removeListener(onChanged);
  }, []);
  return [view, (next) => void chrome.storage.session.set({ [KEY]: next })];
}
