import { expect, test } from '@playwright/test';

/*
 * Search in the header is one control in two shapes: a field with its
 * shortcut on a wide screen, an icon where there is no room for one.
 */
const NAME = 'Search agents, jobs and builders';

test('a wide screen shows search as a field, and "/" opens one search', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/methodology');
  const trigger = page.getByRole('button', { name: NAME });
  await expect(trigger).toHaveCount(1);
  await expect(trigger.getByText('Search agents, jobs…')).toBeVisible();

  // Pressed until the page has taken over from its server HTML.
  await expect(async () => {
    await page.keyboard.press('/');
    await expect(page.getByRole('combobox', { name: NAME })).toHaveCount(1, { timeout: 500 });
  }).toPass();
  const field = page.getByRole('combobox', { name: NAME });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(field).toHaveCount(0);

  // Drawn in on scroll, the row still holds everything in it.
  await page.evaluate(() => window.scrollTo({ top: 500, behavior: 'instant' }));
  await expect(page.locator('header .frame')).toHaveCSS('height', '56px');
  const spill = await page.locator('header .frame').evaluate((row) => row.scrollWidth - row.clientWidth);
  expect(spill).toBe(0);
});

for (const width of [1024, 390]) {
  test(`at ${width}px search is the icon alone`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/methodology');
    const trigger = page.getByRole('button', { name: NAME });
    await expect(trigger).toBeVisible();
    await expect(trigger.getByText('Search agents, jobs…')).toBeHidden();
    expect((await trigger.boundingBox())!.width).toBeLessThanOrEqual(40);
  });
}
