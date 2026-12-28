import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

/** Not the first visit: no hint, and the cards are closed. Call it before `goto`. */
export async function visitAgain(page: Page): Promise<void> {
  await page.addInitScript("localStorage.setItem('stormchaser.visited', 'yes')");
}

/** Opens a tab of the settings and returns what is in it. */
export async function openTab(page: Page, name: 'Storm' | 'Weather' | 'Look' | 'Help' | 'Dev'): Promise<Locator> {
  const button = page.getByRole('button', { name: 'Settings' });
  if (await button.getAttribute('aria-expanded') !== 'true') await button.click();
  await page.getByRole('tab', { name, exact: true }).click();
  const tab = page.getByRole('tabpanel', { name });
  await expect(tab).toBeVisible();
  return tab;
}

/** The numbers for a developer, once they show measured frames. */
export async function openTimes(page: Page): Promise<Locator> {
  const tab = await openTab(page, 'Dev');
  await expect(tab).toHaveText(/Frame interval\d/);
  return tab;
}
