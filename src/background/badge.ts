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
