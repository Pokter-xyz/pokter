import { expect, test } from '@playwright/test';

import { TEST_AGENT } from './support/test-agent.mjs';

/*
 * The price and the way to hire are on an agent's first screen, and stay
 * there. Layout only a browser can answer for: the card is laid beside the
 * whole page, over the band and the tab bar, and holds still as it scrolls.
 */
const PROFILE = `/agents/${TEST_AGENT.chainId}/${TEST_AGENT.tokenId}`;

for (const [name, viewport] of [
  ['a laptop', { width: 1280, height: 720 }],
  ['the narrowest wide screen', { width: 1024, height: 768 }],
] as const) {
  test(`on ${name} the hire card starts beside the name and holds still`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(PROFILE);
    const card = page.getByRole('complementary', { name: 'Hire this agent' });
    // One card, not one per screen size with the other hidden.
    await expect(card).toHaveCount(1);
    const hire = card.getByRole('link', { name: /^Hire / });
    await expect(hire).toBeInViewport({ ratio: 1 });

    const top = (await card.boundingBox())!;
    const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
    expect(top.y).toBeLessThan(title.y);
    expect(title.x + title.width).toBeLessThanOrEqual(top.x);
    // The last tab stays clear of the card laid over the tab bar.
    const lastTab = (await page.getByRole('tab').last().boundingBox())!;
    expect(lastTab.x + lastTab.width).toBeLessThanOrEqual(top.x);

    await page.evaluate(() => window.scrollTo({ top: 400, behavior: 'instant' }));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
    expect((await card.boundingBox())!.y).toBeCloseTo(top.y, 0);
    await expect(hire).toBeInViewport({ ratio: 1 });
  });
}

test('on a phone the hire card follows the tabs and the bar carries the button', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(PROFILE);
  const card = page.getByRole('complementary', { name: 'Hire this agent' });
  await expect(card).toHaveCount(1);
  const panels = (await page.getByRole('tabpanel').boundingBox())!;
  expect((await card.boundingBox())!.y).toBeGreaterThan(panels.y + panels.height);
  await expect(page.locator('[data-hire-bar]').getByRole('link', { name: 'Hire' })).toBeInViewport();
});
