import { expect, test } from '@playwright/test';

/*
 * The winter dressing is decided by the visitor's clock, so the same build
 * wears it in December and has dropped it by 2 January.
 */
test.use({ colorScheme: 'light' });

test('in season it snows on the home page alone, and Scout wears a cap everywhere', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-24T12:00:00Z'));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const snow = page.locator('[data-winter-snow]');
  await expect(snow).toHaveCount(1);
  // Behind the page, and never in the way of a click.
  await expect(snow).toHaveCSS('pointer-events', 'none');
  await expect(snow).toHaveCSS('z-index', '-10');
  // The snow that gathers on the pointer is above the page, so it must not take the pointer's events.
  await expect(page.locator('[data-snow-cursor]')).toHaveCSS('pointer-events', 'none');
  await expect(page.getByRole('button', { name: 'Ask Scout', exact: true }).locator('[data-winter-cap]')).toHaveCount(1);
  // The page keeps its own paper under the snow.
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(243, 241, 235)');

  await page.goto('/methodology');
  await expect(page.getByRole('button', { name: 'Ask Scout', exact: true }).locator('[data-winter-cap]')).toHaveCount(1);
  await expect(snow).toHaveCount(0);
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(243, 241, 235)');
});

test('out of season there is no snow and no cap', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-02T00:00:00Z'));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Ask Scout', exact: true })).toBeVisible();
  // The headline's second line only starts turning once the page is running its own script.
  await page.getByRole('button', { name: 'Ask Scout', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Scout' })).toBeVisible();
  await expect(page.locator('[data-winter-snow], [data-snow-cursor], [data-winter-cap]')).toHaveCount(0);
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(243, 241, 235)');
});
