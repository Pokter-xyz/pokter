import { expect, test } from '@playwright/test';

import { BUYER, reachFundingGate, TESTNET_ESCROW } from './support/funding-gate';
import { SIGNING_METHODS, walletCalls } from './support/mock-wallet';
import { TEST_AGENT } from './support/test-agent.mjs';

/*
 * The checkout up to the one press that moves money, on the real hire
 * routes: the brief compiled, and a price the agent signed and the server
 * verified against the agent's registered wallet before the page would show
 * it. The wallet is a mock that refuses to sign, so paying can be pressed
 * and nothing can be sent.
 *
 * Run on the development server and again on a production build (@production).
 */

const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;
const SENDING = ['eth_sendTransaction', 'wallet_sendCalls'];

for (const tag of ['', '@production ']) {
  test.describe(`${tag}the funding gate`, () => {
    // The first visit compiles the hire page and its routes on a development server.
    test.setTimeout(180_000);

    test('a signed quote opens the pay button at the signed price, before anything is signed', async ({ page }) => {
      const gate = await reachFundingGate(page);

      // The receipt: test tokens, and the price the agent signed for this exact brief.
      await expect(gate.receipt).toContainText('BNB Chain · Testnet');
      await expect(gate.receipt).toContainText('Test tokens');
      await expect(gate.receipt.getByRole('definition').filter({ hasText: /^0\.1 \$U$/ })).toBeVisible();
      await expect(gate.receipt).toContainText('You pay0.1 $U');

      // What the buyer agreed to, and in full: the testnet escrow, and the agent's registered wallet.
      await expect(page.getByText(`I’m paying 0.1 $U to hire ${TEST_AGENT.name} on BNB Testnet.`)).toBeVisible();
      await page.getByText('Full details', { exact: true }).click();
      await expect(page.getByText(`ERC-8183 escrow on BNB Testnet, contract ${TESTNET_ESCROW.commerce}`)).toBeVisible();
      await expect(page.getByText(`${TEST_AGENT.name}, #${TEST_AGENT.tokenId}, paid at ${short(TEST_AGENT.address)}`)).toBeVisible();
      await expect(page.getByText(`$U on BNB Testnet, contract ${TESTNET_ESCROW.paymentToken}`)).toBeVisible();

      await expect(gate.pay).toHaveText('Pay 0.1 $U');
      await expect(gate.pay).toBeEnabled();

      // Getting here asked the wallet for nothing it would have to sign.
      expect((await walletCalls(page)).filter((call) => SIGNING_METHODS.includes(call.method))).toEqual([]);
    });

    test('pressing pay asks the wallet, and a refusal sends nothing', async ({ page }) => {
      const gate = await reachFundingGate(page);
      await expect(gate.pay).toBeEnabled();
      await gate.pay.click();

      // The page says the wallet declined and that nothing moved, and is ready to be pressed again.
      await expect(page.getByText('You declined in the wallet')).toBeVisible();
      await expect(page.getByText('Nothing was sent and no funds moved.')).toBeVisible();
      await expect(gate.pay).toBeEnabled();

      // The press reached the wallet: a transaction to the escrow, from the buyer...
      const calls = await walletCalls(page);
      const sends = calls.filter((call) => SENDING.includes(call.method));
      expect(sends.length).toBeGreaterThan(0);
      const [sent] = (sends[0].params ?? []) as Array<{ from?: string; to?: string; calls?: Array<{ to?: string }> }>;
      expect((sent?.to ?? sent?.calls?.[0]?.to)?.toLowerCase()).toBe(TESTNET_ESCROW.commerce.toLowerCase());
      expect(sent?.from?.toLowerCase()).toBe(BUYER.toLowerCase());
      // ...which refused every request to sign or send, so nothing was sent.
      expect(calls.filter((call) => SIGNING_METHODS.includes(call.method) && call.outcome !== 'refused')).toEqual([]);
      // Nor did anything reach the chain another way.
      expect(gate.chainAsked()).not.toContain('eth_sendRawTransaction');
    });
  });
}
