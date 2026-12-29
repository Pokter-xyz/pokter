import { expect, test } from '@playwright/test';
import { decodeAbiParameters, decodeFunctionData, erc20Abi, parseAbi, parseTransaction, parseUnits, recoverTransactionAddress, type Hex } from 'viem';
import { privateKeyToAddress } from 'viem/accounts';

import { chainNowSeconds } from './support/clock';
import { mockChain, type MockChainState } from './support/mock-chain';
import { reachFundingGate, reachPrice, TESTNET_ESCROW } from './support/funding-gate';
import { addPasskeyDevice, choosePasskeyWallet, keptRecord, passkeyAddress } from './support/passkey';

/*
 * The wallet whose key is made from a passkey, driven with a stand-in
 * fingerprint reader. The key and the signatures are real; only the chain
 * they are sent to is not. The money moving is in
 * tests/fork/device-wallet.fork.mts.
 */

test.setTimeout(100_000);

const approval = (page: import('@playwright/test').Page) => page.getByRole('dialog').filter({ hasText: 'Approve with your passkey' });

test.describe('making and keeping a passkey wallet', () => {
  test('the same passkey opens the same wallet, and its owner can take the key', async ({ page }) => {
    await addPasskeyDevice(page);
    await page.goto('/account');
    await choosePasskeyWallet(page, 'Create a passkey wallet');
    const address = await passkeyAddress(page);

    await page.reload();
    expect(await passkeyAddress(page)).toBe(address);

    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByText('Not open in this browser')).toBeVisible();
    expect(await keptRecord(page)).toBeNull();
    await choosePasskeyWallet(page, 'I already have one');
    expect(await passkeyAddress(page)).toBe(address);

    await page.goto('/workspace/wallet');
    await page.getByRole('button', { name: 'Save the key' }).click();
    await page.getByRole('button', { name: 'Show the key' }).click();
    const shown = page.getByText(/^0x[0-9a-f]{64}$/);
    await expect(shown).toBeVisible();
    const key = (await shown.innerText()) as Hex;
    expect(privateKeyToAddress(key)).toBe(address);
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(shown).toHaveCount(0);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(key.slice(2));
  });

  test('a passkey on one device only is said to be', async ({ page }) => {
    await addPasskeyDevice(page, { synced: false });
    await page.goto('/workspace/wallet');
    await choosePasskeyWallet(page, 'Create a passkey wallet');
    await passkeyAddress(page);
    await expect(page.getByText(/This passkey is on this device only/)).toBeVisible();
  });

  test('an older wallet’s passkey is not opened as a new, empty one', async ({ page }) => {
    const device = await addPasskeyDevice(page);
    await device.addOtherPasskey();
    await page.goto('/account');
    await choosePasskeyWallet(page, 'I already have one');
    await expect(page.getByText('That is your older test wallet')).toBeVisible();
    await expect(page.getByText('If you have not made one yet, press Create a passkey wallet.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open the older wallet' })).toBeVisible();
    expect(await keptRecord(page)).toBeNull();
  });

  test('a device that cannot make a key says so, and keeps nothing', async ({ page }) => {
    await addPasskeyDevice(page, { secrets: false });
    await page.goto('/account');
    await choosePasskeyWallet(page, 'Create a passkey wallet');
    await expect(page.getByText('This device cannot hold the wallet')).toBeVisible();
    expect(await keptRecord(page)).toBeNull();
  });
});

test('the pages say which network fee Pokter covers', async ({ page }) => {
  for (const [path, says] of [['/', /Passkey wallets need no extension\. .*Pokter tops up the network fee of a \$U hire if they run short/], ['/how-it-works', /The network fee is paid in tBNB, free from a faucet\. If the wallet is short of it for a hire paid in \$U, Pokter tops it up\./]] as const) {
    await page.goto(path);
    await expect(page.locator('p').filter({ hasText: says })).toHaveCount(1);
  }
});

test.describe('hiring with a passkey wallet', () => {
  const JOB = parseAbi([
    'function createJob(address provider, address evaluator, uint256 expiredAt, string description, address hook)',
    'function setBudget(uint256 jobId, uint256 budget, bytes data)',
    'function fund(uint256 jobId, uint256 budget, bytes data)',
    'function registerJob(uint256 jobId, address policy)',
    'function execute(bytes32 mode, bytes calls)',
  ]);

  test('one approval, which says what is paid, sends the whole hire', async ({ page }) => {
    await addPasskeyDevice(page);
    const sent: Hex[] = [];
    const accepts: MockChainState['accepts'] = { gasEstimate: 900_000n, take: (serialized) => void sent.push(serialized) };
    let buyer: `0x${string}` = '0x';
    const gate = await reachFundingGate(page, {
      connect: async () => {
        await page.goto('/account');
        await choosePasskeyWallet(page, 'Create a passkey wallet');
        buyer = await passkeyAddress(page);
      },
      chain: { accepts },
    });
    await gate.pay.click();

    await expect(approval(page)).toHaveCount(1);
    await expect(approval(page)).toContainText('Pay 0.1 $U into the escrow');
    await expect(approval(page)).toContainText('It pays for job #1001. If nothing is delivered by the deadline, you can take it back.');
    await expect(approval(page)).toContainText(/up to 0\.0001[0-9] tBNB/);
    await expect(approval(page)).not.toContainText('Check this one carefully');
    expect(sent).toEqual([]);

    await approval(page).getByRole('button', { name: 'Approve' }).click();
    await expect(approval(page)).toHaveCount(0);
    await expect.poll(() => sent.length).toBe(1);

    // One transaction, signed by the wallet on the screen, from its address to itself.
    const tx = parseTransaction(sent[0]);
    expect(await recoverTransactionAddress({ serializedTransaction: sent[0] as never })).toBe(buyer);
    expect([tx.type, tx.chainId, tx.to?.toLowerCase()]).toEqual(['eip7702', 97, buyer.toLowerCase()]);

    // It carries exactly the hire: the job, its rules, its price, that much of the token, and the payment.
    const { args } = decodeFunctionData({ abi: JOB, data: tx.data! });
    const [calls] = decodeAbiParameters([{ type: 'tuple[]', components: [{ name: 'to', type: 'address' }, { name: 'value', type: 'uint256' }, { name: 'data', type: 'bytes' }] }], args[1] as Hex);
    const named = calls.map((call) => ({ ...call, ...decodeFunctionData({ abi: [...JOB, ...erc20Abi], data: call.data }) }));
    expect(named.map((call) => call.functionName)).toEqual(['createJob', 'registerJob', 'setBudget', 'approve', 'fund']);
    expect(named.every((call) => call.value === 0n)).toBe(true);
    expect(named[3].to.toLowerCase()).toBe(TESTNET_ESCROW.paymentToken.toLowerCase());
    expect(named[3].args).toEqual([TESTNET_ESCROW.commerce, parseUnits('0.1', 18)]);
    expect(named[4].args.slice(0, 2)).toEqual([1001n, parseUnits('0.1', 18)]);
  });

  test('a wallet made at the checkout, after the price, can pay; declining sends nothing', async ({ page }) => {
    await addPasskeyDevice(page);
    const sent: Hex[] = [];
    await reachPrice(page, {
      connect: async () => {},
      chain: { accepts: { gasEstimate: 900_000n, take: (serialized) => void sent.push(serialized) } },
    });
    await choosePasskeyWallet(page, 'Create a passkey wallet');
    await page.getByRole('checkbox', { name: 'The brief says exactly what I want done.' }).check();
    await page.getByRole('checkbox', { name: /^I’m paying / }).check();
    await page.getByRole('button', { name: /^Pay \d/ }).click();
    await approval(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('Nothing was sent and no funds moved.')).toBeVisible();
    expect(sent).toEqual([]);
  });

  /** A wallet with 100 $U and no tBNB at the pay button, and a top-up service that answers as told. */
  async function withNoCoin(page: import('@playwright/test').Page, answer: { status: number; json: object }, lands = 0n) {
    await addPasskeyDevice(page);
    const sent: Hex[] = [];
    const asked: string[] = [];
    let native = 0n;
    await page.route('**/api/wallet/sponsor-gas', (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { available: true } });
      asked.push((route.request().postDataJSON() as { address: string }).address);
      native = lands;
      return route.fulfill(answer);
    });
    let buyer = '';
    const gate = await reachFundingGate(page, {
      connect: async () => {
        await page.goto('/account');
        await choosePasskeyWallet(page, 'Create a passkey wallet');
        buyer = await passkeyAddress(page);
      },
      chain: { native: () => native, accepts: { gasEstimate: 900_000n, take: (serialized) => void sent.push(serialized) } },
    });
    return { ...gate, sent, asked, buyer };
  }

  test('Pokter covers the fee of a wallet with no tBNB, then asks for the one approval', async ({ page }) => {
    const gate = await withNoCoin(page, { status: 200, json: { status: 'funded' } }, parseUnits('0.004', 18));
    await expect(gate.receipt.getByText('covered by Pokter')).toBeVisible();
    await expect(page.getByText(/Too low for the network fee/)).toHaveCount(0);
    expect(gate.asked).toEqual([]);

    await gate.pay.click();
    await expect(approval(page)).toContainText('Pay 0.1 $U into the escrow');
    await expect(approval(page)).not.toContainText('Not enough tBNB');
    expect(gate.asked).toEqual([gate.buyer]);
    await expect(page.getByText('Covering the network fee')).toBeVisible();

    await approval(page).getByRole('button', { name: 'Approve' }).click();
    await expect.poll(() => gate.sent.length).toBe(1);
  });

  test('when Pokter will not cover it, the hire stops with the reason and nothing is sent', async ({ page }) => {
    const gate = await withNoCoin(page, { status: 429, json: { status: 'refused', reason: 'Gas sponsorship limit reached for today.' } });
    await gate.pay.click();
    await expect(page.getByText('Gas sponsorship limit reached for today. This wallet holds no tBNB, and a hire needs at least 0.0009 tBNB for the network fee.')).toBeVisible();
    await expect(approval(page)).toHaveCount(0);
    expect(gate.sent).toEqual([]);
  });

  test('without the network’s coin, the approval is closed and says where to get some', async ({ page }) => {
    await addPasskeyDevice(page);
    const sent: Hex[] = [];
    await mockChain(page, { chainId: 97, now: chainNowSeconds(), native: 0n, gasPrice: 100_000_000n, accepts: { gasEstimate: 50_000n, take: (serialized) => void sent.push(serialized) } });
    await page.goto('/account');
    await choosePasskeyWallet(page, 'Create a passkey wallet');
    await passkeyAddress(page);
    await page.getByRole('button', { name: 'Set escrow approval to zero' }).click();
    await expect(approval(page)).toContainText('Stop the escrow taking $U');
    await expect(approval(page)).toContainText('Not enough tBNB');
    await expect(approval(page).getByRole('link', { name: 'Get test tBNB' })).toBeVisible();
    await expect(approval(page).getByRole('button', { name: 'Approve' })).toBeDisabled();
    await approval(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText(/was cancelled\. No transaction was submitted\./)).toBeVisible();
    expect(sent).toEqual([]);
  });
});
