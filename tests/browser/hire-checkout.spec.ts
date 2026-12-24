import { expect, test, type Page } from '@playwright/test';

import { reachFundingGate, reachPrice } from './support/funding-gate';
import { TEST_AGENT } from './support/test-agent.mjs';

/*
 * The checkout as a page: what the buyer has to agree to before the pay
 * button opens, what takes that agreement away again, and whether it fits
 * the screen it is on.
 */

const WIDTHS = [320, 360, 390, 768, 1280];

test.describe('the checkout', () => {
  // The first visit compiles the hire page and its routes on a development server.
  test.setTimeout(180_000);

  test('every box ticked opens the pay button, and an edited brief closes it again', async ({ page }) => {
    const gate = await reachFundingGate(page, { confirm: false });
    await expect(gate.pay).toBeDisabled();
    await expect(page.getByText('Two boxes left to tick.').first()).toBeVisible();
    await gate.briefTick.check();
    await expect(gate.pay).toBeDisabled();
    await expect(page.getByText('One box left to tick.').first()).toBeVisible();
    await gate.amountTick.check();
    await expect(gate.pay).toBeEnabled();

    // The price was signed for the old words: it is gone, and so are both ticks.
    await page.getByRole('textbox', { name: 'What do you need?' }).fill(`${gate.brief}, and the borrow limit`);
    await expect(gate.pay).toHaveCount(0);
    await expect(gate.receipt).toContainText('You payafter your brief');
    await expect(gate.briefTick).not.toBeChecked();
    await expect(gate.briefTick).toBeDisabled();
    await page.getByRole('button', { name: 'Get a new price' }).click();
    await expect(gate.pay).toBeVisible();
    await expect(gate.pay).toBeDisabled();
    await expect(gate.briefTick).not.toBeChecked();
  });

  test('says what is missing before it can ask, and leads there', async ({ page }) => {
    await page.route((url) => url.hostname !== 'localhost' && url.hostname !== '127.0.0.1', (route) => route.abort('blockedbyclient'));
    await page.goto(`/hire/${TEST_AGENT.chainId}/${TEST_AGENT.tokenId}`);
    await expect(page.getByRole('button', { name: 'Get the price' })).toBeDisabled();
    await page.getByRole('button', { name: 'Write what you need first.' }).click();
    await expect(page.getByRole('textbox', { name: 'What do you need?' })).toBeFocused();
  });

  test('fits every width, with one button in reach', async ({ page }) => {
    await reachPrice(page);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate(() => window.scrollTo(0, 0));
      expect(await sideways(page), `at ${width}px`).toEqual([]);
      const pay = page.getByRole('button', { name: /^Pay \d/ });
      await expect(pay, `one pay button at ${width}px`).toHaveCount(1);
      await expect(pay, `in view at ${width}px`).toBeInViewport({ ratio: 1 });
    }
    // Side by side where there is room for both.
    const receipt = (await page.getByRole('complementary', { name: 'Receipt' }).boundingBox())!;
    const brief = (await page.getByRole('textbox', { name: 'What do you need?' }).boundingBox())!;
    expect(receipt.x).toBeGreaterThan(brief.x + brief.width);
  });
});

/** Whatever runs past the right edge of the page. */
const sideways = (page: Page) =>
  page.evaluate(() => {
    const edge = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= edge) return [];
    return [...document.querySelectorAll('main *, aside *')].filter((e) => e.getBoundingClientRect().right > edge + 0.5).map((e) => (e.textContent || e.tagName).slice(0, 60));
  });
