import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

/** The player has been open in this browser before: no hint, and the cards are closed. Call it before `goto`. */
export async function visitAgain(page: Page): Promise<void> {
  await page.addInitScript("localStorage.setItem('stormchaser.visited', 'yes')");
}

/** Waits until the page has loaded and opens the player, which is hidden at first. */
export async function showPlayer(page: Page): Promise<Locator> {
  const player = page.getByRole('region', { name: 'Player' });
  const button = page.getByRole('button', { name: 'Show controls' });
  await expect(player.or(button)).toBeVisible();
  if (await button.isVisible()) await button.click();
  await expect(player).toBeVisible();
  return player;
}

/** Opens a tab of the settings and returns what is in it. */
export async function openTab(page: Page, name: 'Storm' | 'Weather' | 'Look' | 'Help' | 'Dev'): Promise<Locator> {
  await showPlayer(page);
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
