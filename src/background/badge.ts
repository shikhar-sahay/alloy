import type { AlloyState } from '../core/model.ts';

/** Marks captured tabs on the toolbar icon, so capture is visible with every Alloy window closed. */
export async function showCaptureBadge(tabId: number, active: boolean): Promise<void> {
  try {
    await Promise.all([
      chrome.action.setBadgeText({ tabId, text: active ? 'ON' : '' }),
      chrome.action.setTitle({
        tabId,
        title: active ? 'Alloy is controlling the volume of this tab' : 'Alloy',
      }),
      chrome.action.setBadgeBackgroundColor({ tabId, color: '#A6B2C8' }),
      chrome.action.setBadgeTextColor({ tabId, color: '#141518' }),
    ]);
  } catch {
    // The tab closed in the meantime, and its badge went with it.
  }
}

const captured = (s: AlloyState) =>
  new Set(s.sessions.flatMap((x) => (x.status === 'active' ? x.tabId : [])));

/** Keeps every badge true, however a session began or ended. */
export async function followBadges(state: AlloyState, before: AlloyState): Promise<void> {
  const now = captured(state);
  const then = captured(before);
  await Promise.all([
    ...[...now].filter((id) => !then.has(id)).map((id) => showCaptureBadge(id, true)),
    ...[...then].filter((id) => !now.has(id)).map((id) => showCaptureBadge(id, false)),
  ]);
}
