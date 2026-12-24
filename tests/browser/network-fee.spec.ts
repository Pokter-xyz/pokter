import { expect, test } from '@playwright/test';
import { parseUnits } from 'viem';

import { reachFundingGate } from './support/funding-gate';

/*
 * What the checkout says about the network fee. At the test chain's
 * 0.1 gwei a whole hire needs about 0.0009 tBNB in hand; the page used to
 * call anything under 0.002 too low.
 */
test.describe('the balance for the network fee', () => {
  // The first visit compiles the hire page and its routes on a development server.
  test.setTimeout(180_000);
  const tooLow = /Too low for the network fee/;

  test('0.0019 tBNB is enough, and nothing says otherwise', async ({ page }) => {
    const gate = await reachFundingGate(page, { chain: { native: parseUnits('0.0019', 18) } });
    await expect.poll(() => gate.chainAsked().includes('eth_gasPrice')).toBe(true);
    await expect(page.getByText(tooLow)).toHaveCount(0);
    await expect(gate.pay).toBeEnabled();
  });

  test('a balance that cannot cover it is called too low, with how much to keep', async ({ page }) => {
    await reachFundingGate(page, { chain: { native: parseUnits('0.00039', 18) } });
    await expect(page.getByText('Too low for the network fee: this wallet has 0.0003 tBNB. Keep about 0.0009 tBNB.')).toBeVisible();
  });

  test('when the network gives no price, a small balance is not called too low', async ({ page }) => {
    const gate = await reachFundingGate(page, { chain: { native: parseUnits('0.0019', 18), gasPrice: undefined } });
    await expect.poll(() => gate.chainAsked().filter((m) => m === 'eth_gasPrice').length).toBeGreaterThan(0);
    await expect(page.getByText(tooLow)).toHaveCount(0);
  });
});
