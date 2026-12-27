import type { Page } from '@playwright/test';

/** Opens one page of the Downloads view. */
export const show = (panel: Page, name: 'Detected' | 'Queue' | 'History') =>
  panel.locator('.segmented label', { hasText: new RegExp(`^${name}`) }).click();
