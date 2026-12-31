import { expect, test, type Page } from '@playwright/test';

import { TEST_AGENT } from './support/test-agent.mjs';

/* Light and dark on the hire page, which has no site header to change it from. */

const HIRE = `/hire/97/${TEST_AGENT.tokenId}`;
const LIGHT = 'rgb(243, 241, 235)';
const DARK = 'rgb(20, 21, 23)';
const paper = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const chosen = async (page: Page) => (await page.context().cookies()).find((cookie) => cookie.name === 'pokter-theme')?.value;

test.setTimeout(120_000);

test('the hire page follows the device, and changes with it', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(HIRE);
  await expect.poll(() => paper(page)).toBe(LIGHT);
  await expect(page.getByRole('button', { name: 'Switch to dark mode' })).toBeVisible();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => paper(page)).toBe(DARK);
  await expect(page.getByRole('button', { name: 'Switch to light mode' })).toBeVisible();
});

test('one press flips it, a reload keeps it, and pressing back follows the device again', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(HIRE);
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await expect.poll(() => paper(page)).toBe(DARK);
  expect(await chosen(page)).toBe('dark');

  await page.reload();
  await expect.poll(() => paper(page)).toBe(DARK);
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await expect.poll(() => paper(page)).toBe(LIGHT);
  expect(await chosen(page)).toBeUndefined();

  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => paper(page)).toBe(DARK);
});

test('the switch works the same with motion turned off', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goto(HIRE);
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await expect.poll(() => paper(page)).toBe(LIGHT);
  expect(await chosen(page)).toBe('light');
});

test('two quick presses end where they started, with nothing left behind', async ({ page }) => {
  const faults: string[] = [];
  page.on('pageerror', (error) => faults.push(error.message));
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(HIRE);
  const flip = page.getByRole('button', { name: /^Switch to (dark|light) mode$/ });
  await expect(flip).toBeVisible();
  await flip.evaluate((button: HTMLElement) => {
    button.click();
    button.click();
  });
  await expect(page.locator('html[data-flipping]')).toHaveCount(0);
  expect(await paper(page)).toBe(LIGHT);
  expect(await chosen(page)).toBeUndefined();
  expect(faults).toEqual([]);
});
