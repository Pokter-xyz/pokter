import { expect, test } from '@playwright/test';

import { TEST_AGENT } from './support/test-agent.mjs';

/*
 * The price and the way to hire are on an agent's first screen, and stay
 * there, with who built the agent at the foot. Layout only a browser can
 * answer for: the hire card, the assistant's and the builder's fit the window
 * together, nothing on the left runs behind them, and they do not move as the page
 * scrolls.
 */
const PROFILE = `/agents/${TEST_AGENT.chainId}/${TEST_AGENT.tokenId}`;

for (const [name, viewport] of [
  ['a laptop', { width: 1280, height: 720 }],
  ['the narrowest wide screen', { width: 1024, height: 768 }],
] as const) {
  test(`on ${name} the hire, assistant and builder cards fit the window and stay there`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(PROFILE);
    const card = page.getByRole('complementary', { name: 'Hire this agent' });
    // One card, not one per screen size with the other hidden.
    await expect(card).toHaveCount(1);
    const hire = card.getByRole('link', { name: /^Hire / });
    await expect(hire).toBeInViewport({ ratio: 1 });

    const top = (await card.boundingBox())!;
    // Who built it is read with the price, not after a scroll.
    const builder = page.getByRole('region', { name: 'Builder identity' });
    await expect(builder).toBeInViewport({ ratio: 1 });
    // One under the other, with nothing inside either out of reach.
    const panel = card.locator('..');
    const assistant = page.getByRole('region', { name: 'Hire with your AI assistant' });
    const between = (await assistant.boundingBox())!;
    expect(between.y).toBeGreaterThan(top.y + top.height);
    expect((await builder.boundingBox())!.y).toBeGreaterThan(between.y + between.height);
    const fits = () => panel.evaluate((el) => el.scrollHeight - el.clientHeight);
    expect(await fits()).toBeLessThanOrEqual(0);
    const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
    expect(top.y).toBeLessThan(title.y);
    expect(title.x + title.width).toBeLessThanOrEqual(top.x);
    // The tabs, their rule and the panels all end before the card's column.
    for (const part of [page.getByRole('tab').last(), page.getByRole('tablist').locator('..'), page.getByRole('tabpanel')]) {
      const box = (await part.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(top.x);
    }

    await page.evaluate(() => window.scrollTo({ top: 400, behavior: 'instant' }));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
    expect((await card.boundingBox())!.y).toBeCloseTo(top.y, 0);
    await expect(hire).toBeInViewport({ ratio: 1 });
    await expect(builder).toBeInViewport({ ratio: 1 });

    // Copying says what to do next without pushing anything out of the window.
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await assistant.getByRole('button', { name: /^I have an AI assistant/ }).click();
    await expect(assistant.getByRole('button', { name: /^Prompt copied Now paste it into your assistant/ })).toBeVisible();
    expect((await assistant.boundingBox())!.height).toBeCloseTo(between.height, 0);
  });
}

test('the assistant card copies a prompt that ends at this agent’s hire page', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(PROFILE);
  await page.getByRole('button', { name: /^I have an AI assistant/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Now paste it into your assistant.' })).toBeAttached();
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
  await page.getByRole('button', { name: /^I have an AI assistant/ }).click();
  await expect(page.getByRole('textbox', { name: 'The text to copy' })).toHaveValue(/\?task=/);
});

for (const width of [1440, 1024, 360]) {
  test(`at ${width}px the header keeps its actions on one line and its status whole`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(PROFILE);
    const actions = [/^Ask Scout about this agent$/, /^Follow/, /^Save/, /^More for /].map((name) => page.getByRole('main').getByRole('button', { name }).first());
    const middles = await Promise.all(actions.map(async (action) => { const box = (await action.boundingBox())!; return Math.round(box.y + box.height / 2); }));
    expect(new Set(middles).size).toBe(1);
    // The ring's meaning is also said in words, starting on the edge the actions start on.
    const status = page.getByRole('main').getByRole('listitem').filter({ hasText: /^(Answering now|No answer just now)$/ });
    await expect(status).toBeVisible();
    const words = await status.evaluate((el) => { const dot = el.querySelector('span')!.getBoundingClientRect(); return dot.left; });
    expect(words).toBeCloseTo((await actions[0].boundingBox())!.x, 0);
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
