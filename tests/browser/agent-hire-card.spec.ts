import { expect, test } from '@playwright/test';

import { TEST_AGENT } from './support/test-agent.mjs';

/*
 * The price and the way to hire are on an agent's first screen, and stay
 * there, with who built the agent at the foot. Layout only a browser can
 * answer for: the panel runs down the side from the header to the foot of the
 * window, nothing on the left runs behind it, and it stays as the page
 * scrolls.
 */
const PROFILE = `/agents/${TEST_AGENT.chainId}/${TEST_AGENT.tokenId}`;

for (const [name, viewport] of [
  ['a laptop', { width: 1280, height: 720 }],
  ['the narrowest wide screen', { width: 1024, height: 768 }],
] as const) {
  test(`on ${name} the hire panel fills the side of the window and stays there`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(PROFILE);
    const card = page.getByRole('complementary', { name: 'Hire this agent' });
    // One card, not one per screen size with the other hidden.
    await expect(card).toHaveCount(1);
    const hire = card.getByRole('link', { name: /^Hire / });
    await expect(hire).toBeInViewport({ ratio: 1 });

    const top = (await card.boundingBox())!;
    // From the header down to the foot of the window, with nothing inside it out of reach.
    const panel = card.locator('..');
    const header = (await page.locator('header').first().boundingBox())!;
    const filled = (await panel.boundingBox())!;
    expect(filled.y).toBeCloseTo(header.y + header.height, 0);
    expect(filled.y + filled.height).toBeCloseTo(viewport.height, 0);
    expect(await panel.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
    const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
    expect(top.y).toBeLessThan(title.y);
    expect(title.x + title.width).toBeLessThanOrEqual(top.x);
    // Who built it is read with the price, not after a scroll.
    const builder = page.getByRole('region', { name: 'Builder identity' });
    await expect(builder).toBeInViewport({ ratio: 1 });
    // The tabs, their rule and the panels all end before the card's column.
    for (const part of [page.getByRole('tab').last(), page.getByRole('tablist').locator('..'), page.getByRole('tabpanel')]) {
      const box = (await part.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(top.x);
    }

    await page.evaluate(() => window.scrollTo({ top: 400, behavior: 'instant' }));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
    // The header is 8px shorter once scrolled, and the panel moves up with it and no further.
    expect(Math.abs((await card.boundingBox())!.y - top.y)).toBeLessThanOrEqual(8);
    await expect(hire).toBeInViewport({ ratio: 1 });
    await expect(builder).toBeInViewport({ ratio: 1 });
  });
}

test('the panel copies a prompt that ends at this agent’s hire page', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(PROFILE);
  await page.getByRole('button', { name: 'Copy for your AI assistant' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Now paste it into your assistant.' })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain(`/hire/${TEST_AGENT.chainId}/${TEST_AGENT.tokenId}?task=`);
  // The agent's own name is text a stranger typed, so it never travels in the buyer's words.
  const name = (await page.getByRole('heading', { level: 1 }).textContent())!.trim();
  expect(copied).not.toContain(name);
});

test('a browser that refuses the copy shows the text to select instead', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('refused')) } });
    document.execCommand = () => false;
  });
  await page.goto(PROFILE);
  await page.getByRole('button', { name: 'Copy for your AI assistant' }).click();
  await expect(page.getByRole('textbox', { name: 'The text to copy' })).toHaveValue(/\?task=/);
});

test('on a phone the hire card follows the tabs and the bar carries the button', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(PROFILE);
  const card = page.getByRole('complementary', { name: 'Hire this agent' });
  await expect(card).toHaveCount(1);
  const panels = (await page.getByRole('tabpanel').boundingBox())!;
  expect((await card.boundingBox())!.y).toBeGreaterThan(panels.y + panels.height);
  await expect(page.locator('[data-hire-bar]').getByRole('link', { name: 'Hire' })).toBeInViewport();
});

test('changing tabs on a phone never widens the page under the bar', async ({ browser }) => {
  // A phone's own viewport grows with whatever overflows it, taking the fixed bar along.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto(PROFILE);
  const bar = page.locator('[data-hire-bar]');
  await expect(bar).toBeVisible();
  for (const tab of ['Evidence', 'Technical', 'Overview']) {
    await page.getByRole('tab', { name: tab }).click();
    // Every frame of the slide, not only where it comes to rest.
    const widest = await page.evaluate(async () => {
      let width = 0;
      const start = performance.now();
      while (performance.now() - start < 450) {
        await new Promise((done) => requestAnimationFrame(done));
        width = Math.max(width, document.documentElement.scrollWidth, window.innerWidth);
      }
      return width;
    });
    expect(widest, tab).toBe(390);
  }
  await context.close();
});
