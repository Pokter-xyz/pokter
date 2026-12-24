import { expect, test } from '@playwright/test';
import { decodeFunctionData, parseAbi, parseUnits, type Hex } from 'viem';

import { BUYER, reachFundingGate, TESTNET_ESCROW } from './support/funding-gate';
import { SIGNING_METHODS, walletCalls } from './support/mock-wallet';

/*
 * The checkout for a buyer who holds none of the agent's token.
 *
 * Testnet has no dollar stablecoins to swap, so what is walked here is BNB:
 * offered with the most it can cost, and spent only after the button is
 * pressed. The stablecoins, and the money actually moving, are in
 * tests/pay-with.test.mts and tests/fork/pay-with.fork.mts.
 */

const ROUTER = '0x1b81D678ffb9C0263b24A97847620C99d213eB14';
const ROUTER_ABI = parseAbi(['function multicall(bytes[] data) payable returns (bytes[])']);
const EMPTY = { [TESTNET_ESCROW.paymentToken]: { balance: 0n, decimals: 18, symbol: 'U' } };

test.describe('paying with something else the wallet holds', () => {
  // The first visit compiles the hire page and its routes on a development server.
  test.setTimeout(180_000);

  test('BNB is offered at a stated most, and the swap is the first thing the wallet is asked', async ({ page }) => {
    const gate = await reachFundingGate(page, { chain: { tokens: EMPTY, bnbPerToken: parseUnits('0.0022', 18) } });

    // 0.1 $U at 0.0022 tBNB each is 0.00022, and 1% over that is the most it can cost.
    const choice = page.getByRole('radiogroup', { name: 'Pay with' });
    await expect(choice.getByRole('radio', { name: /tBNB/ })).toBeChecked();
    await expect(choice.getByRole('radio', { name: /\$U/ })).toBeDisabled();
    await expect(page.getByText(/Pokter first swaps at most/)).toContainText('is paid in $U. Pokter first swaps at most 0.000223 tBNB for the 0.1 $U this wallet is missing, on PancakeSwap. Your wallet asks for that separately.');
    await expect(gate.receipt).toContainText('Price0.1 $U');
    await expect(gate.receipt).toContainText('Swap tBNB for $Uat most 0.000223 tBNB');
    await expect(gate.receipt).toContainText('You pay0.000223 tBNBat most, including the swap');
    await expect(page.getByText(/^I’m paying at most 0\.000223 tBNB to hire/)).toBeVisible();
    await expect(gate.pay).toBeEnabled();
    expect((await walletCalls(page)).filter((call) => SIGNING_METHODS.includes(call.method))).toEqual([]);

    await gate.pay.click();
    await expect(page.getByText('You declined in the wallet')).toBeVisible();
    await expect(page.getByText('Nothing was sent and no funds moved.')).toBeVisible();

    // One request: the swap, for the most the screen said, to PancakeSwap's router. The job was never reached.
    const sends = (await walletCalls(page)).filter((call) => SIGNING_METHODS.includes(call.method));
    expect(sends.map((call) => [call.method, call.outcome])).toEqual([['eth_sendTransaction', 'refused']]);
    const [sent] = sends[0].params as [{ from: string; to: string; value: Hex; data: Hex }];
    expect(sent.from.toLowerCase()).toBe(BUYER.toLowerCase());
    expect(sent.to.toLowerCase()).toBe(ROUTER.toLowerCase());
    expect(BigInt(sent.value)).toBe(222_200_000_000_000n);
    expect(decodeFunctionData({ abi: ROUTER_ABI, data: sent.data }).args[0]).toHaveLength(2);
  });

  test('with no pool, the page says so and does not let the buyer press on', async ({ page }) => {
    const gate = await reachFundingGate(page, { payable: false, chain: { tokens: EMPTY, bnbPerToken: 0n } });
    await expect(page.getByText(/nothing in this wallet covers it/)).toBeVisible();
    await expect(gate.amountTick).toBeDisabled();
    await expect(gate.pay).toBeDisabled();
  });

  test('a price that could not be read is not called a missing pool, and can be asked for again', async ({ page }) => {
    const gate = await reachFundingGate(page, { payable: false, chain: { tokens: EMPTY } });
    await expect(page.getByText(/Pokter could not check what else in it can pay/)).toBeVisible({ timeout: 45_000 });
    await expect(page.getByRole('button', { name: 'Check again' })).toBeVisible();
    await expect(gate.pay).toBeDisabled();
  });
});
