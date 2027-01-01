import { expect, test, type Page } from '@playwright/test';
import { parseTransaction, recoverTransactionAddress, type Hex } from 'viem';
import { privateKeyToAddress } from 'viem/accounts';

import { reachFundingGate } from './support/funding-gate';
import type { MockChainState } from './support/mock-chain';
import { addPasskeyDevice, answerNewOwner, choosePasskeyWallet, keptRecord, passkeyAddress } from './support/passkey';

/*
 * The passkey wallet with its signing page at an address of its own: the
 * real site and the real page, each on its own host, with a stand-in
 * fingerprint reader.
 */

test.setTimeout(100_000);

const SIGNER = `http://sign.localhost:${Number(process.env.POKTER_TEST_PORT ?? 4391) + 1}`;

/**
 * Presses something that opens the signing page and returns its window. The
 * stand-in reader lives as long as the window does, so `keep` holds one
 * window open for a whole test, as a phone keeps its passkeys.
 */
async function signingWindow(page: Page, press: () => Promise<void>, { keep = true } = {}): Promise<Page> {
  if (keep) await page.context().addInitScript(() => { if (location.hostname === 'sign.localhost') window.close = () => {}; });
  const [signing] = await Promise.all([page.waitForEvent('popup'), press()]);
  await addPasskeyDevice(signing);
  return signing;
}

async function makeWallet(page: Page, options?: { keep?: boolean }): Promise<Page> {
  await answerNewOwner(page);
  await page.goto('/account');
  const signing = await signingWindow(page, () => choosePasskeyWallet(page, 'Create a passkey wallet'), options);
  await signing.getByRole('button', { name: 'Create' }).click();
  return signing;
}

test.describe('the signing page @signing', () => {
  test('makes the wallet, closes, and tells the site only its address', async ({ page }) => {
    const signing = await makeWallet(page, { keep: false });
    await expect.poll(() => signing.isClosed()).toBe(true);
    const address = await passkeyAddress(page);
    expect(JSON.parse((await keptRecord(page))!)).toEqual({ credentialId: null, address, synced: true });
    await page.reload();
    expect(await passkeyAddress(page)).toBe(address);
  });

  test('still gets the wallet when the site was loaded again meanwhile, as a phone may do', async ({ page }) => {
    await answerNewOwner(page);
    await page.goto('/account');
    const signing = await signingWindow(page, () => choosePasskeyWallet(page, 'Create a passkey wallet'), { keep: false });
    await expect(signing.getByRole('button', { name: 'Create' })).toBeVisible();
    await page.reload();
    await signing.getByRole('button', { name: 'Create' }).click();
    const address = await passkeyAddress(page);
    expect(JSON.parse((await keptRecord(page))!)).toEqual({ credentialId: null, address, synced: true });
    await expect.poll(() => signing.isClosed()).toBe(true);
  });

  test('keeps the answer on screen while the site is away, and helps when it was missed', async ({ page }) => {
    await answerNewOwner(page);
    await page.goto('/account');
    const signing = await signingWindow(page, () => choosePasskeyWallet(page, 'Create a passkey wallet'), { keep: false });
    await expect(signing.getByRole('button', { name: 'Create' })).toBeVisible();
    await page.goto('about:blank');
    await signing.getByRole('button', { name: 'Create' }).click();
    await signing.getByRole('button', { name: 'Back to Pokter' }).click();
    await expect.poll(() => signing.isClosed()).toBe(true);
    await page.goto('/account');
    await page.getByRole('button', { name: 'Sign in', exact: true }).first().click();
    await page.getByRole('button', { name: /^Passkey wallet/ }).click();
    await expect(page.getByText('Pokter did not hear back from the signing page')).toBeVisible();
  });

  test('opens the same wallet again, and shows its key on its own page only', async ({ page }) => {
    const signing = await makeWallet(page);
    const address = await passkeyAddress(page);
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await choosePasskeyWallet(page, 'I already have one');
    await signing.getByRole('button', { name: 'Open' }).click();
    expect(await passkeyAddress(page)).toBe(address);

    await page.goto('/workspace/wallet');
    await page.getByRole('button', { name: 'Save the key' }).click();
    await signing.getByRole('button', { name: 'Show the key' }).click();
    const key = (await signing.locator('code').innerText()) as Hex;
    expect(privateKeyToAddress(key)).toBe(address);
    expect(await page.content()).not.toContain(key.slice(2));
    await signing.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByText('Continue on sign.localhost')).toHaveCount(0);
    for (const one of [page, signing]) expect(await one.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(key.slice(2));
  });

  async function atThePayButton(page: Page, sent: Hex[]) {
    const accepts: MockChainState['accepts'] = { gasEstimate: 900_000n, take: (serialized) => void sent.push(serialized) };
    let signing!: Page;
    let buyer = '';
    const gate = await reachFundingGate(page, {
      connect: async (_, chainOn) => {
        signing = await makeWallet(page);
        await chainOn(signing);
        buyer = await passkeyAddress(page);
      },
      chain: { accepts },
    });
    return { ...gate, signing, buyer };
  }

  test('shows the whole hire in its own words, and one approval sends it', async ({ page }) => {
    const sent: Hex[] = [];
    const { pay, signing, buyer } = await atThePayButton(page, sent);
    await pay.click();
    await expect(page.getByText(/^Continue on sign\.localhost/)).toBeVisible();
    await expect(signing.getByRole('heading', { name: 'Pay 0.1 $U into the escrow' })).toBeVisible();
    await expect(signing.getByText('It pays for job #1001. If nothing is delivered by the deadline, you can take it back.')).toBeVisible();
    await expect(signing.locator('dl')).toContainText(/Network feeup to 0\.0001[0-9] tBNB/);
    await expect(signing.locator('dl')).toContainText(/Asked bylocalhost:\d+/);
    await expect(signing.getByText('Check this one carefully')).toHaveCount(0);
    expect(sent).toEqual([]);

    await signing.getByRole('button', { name: 'Approve' }).click();
    await expect.poll(() => sent.length).toBe(1);
    const tx = parseTransaction(sent[0]);
    expect(await recoverTransactionAddress({ serializedTransaction: sent[0] as never })).toBe(buyer);
    expect([tx.type, tx.chainId, tx.to?.toLowerCase()]).toEqual(['eip7702', 97, buyer.toLowerCase()]);
    await expect(page.getByText(/^Continue on sign\.localhost/)).toHaveCount(0);
  });

  test('cancelling there, or closing the window, sends nothing', async ({ page }) => {
    const sent: Hex[] = [];
    const { pay, signing } = await atThePayButton(page, sent);
    await pay.click();
    await signing.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('Nothing was sent and no funds moved.')).toBeVisible();

    await page.getByRole('button', { name: /^Pay \d/ }).click();
    await expect(signing.getByRole('button', { name: 'Approve' })).toBeVisible();
    await signing.close();
    await expect(page.getByText(/^Continue on sign\.localhost/)).toHaveCount(0);
    await expect(page.getByText('Nothing was sent and no funds moved.')).toBeVisible();
    expect(sent).toEqual([]);
  });

  test('a window still repeating its last answer is not taken to have answered the next ask', async ({ page }) => {
    const sent: Hex[] = [];
    const { pay, signing } = await atThePayButton(page, sent);
    /* Long enough for the page about to be replaced to repeat that it made the wallet. */
    await page.context().route(`${SIGNER}/`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      await route.continue();
    });
    await pay.click();
    await expect(signing.getByRole('heading', { name: 'Pay 0.1 $U into the escrow' })).toBeVisible();
    await signing.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('Nothing was sent and no funds moved.')).toBeVisible();
    expect(sent).toEqual([]);
  });

  test('a browser that blocks the window is asked for one more tap', async ({ page }) => {
    await answerNewOwner(page);
    await page.addInitScript(() => {
      const open = window.open.bind(window);
      let blocked = false;
      window.open = (...args) => (blocked ? open(...args) : ((blocked = true), null));
    });
    await page.goto('/account');
    await choosePasskeyWallet(page, 'Create a passkey wallet');
    await expect(page.getByText('One more tap')).toBeVisible();
    const signing = await signingWindow(page, () => page.getByRole('button', { name: 'Continue', exact: true }).click(), { keep: false });
    await signing.getByRole('button', { name: 'Create' }).click();
    await passkeyAddress(page);
  });
});

test.describe('what other pages cannot do @signing', () => {
  test('a script on the site cannot use the signing page’s passkey', async ({ page }) => {
    await page.goto('/account');
    await addPasskeyDevice(page);
    const asked = await page.evaluate(() => navigator.credentials.get({ publicKey: { challenge: new Uint8Array(32), rpId: 'sign.localhost' } }).then(() => 'answered', (error: Error) => error.name));
    expect(asked).toBe('SecurityError');
  });

  test('another site gets no answer from it, and cannot put it in a frame', async ({ page }) => {
    await page.route('http://other.localhost/', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>other</title><button>go</button>' }));
    await page.goto('http://other.localhost/');
    await page.evaluate((signer) => {
      const heard: unknown[] = [];
      Object.assign(window, { heard });
      addEventListener('message', (event) => heard.push(event.data));
      document.querySelector('button')!.onclick = () => {
        const signing = window.open(signer)!;
        setInterval(() => signing.postMessage({ pokter: 'pokter-sign/1', body: { kind: 'create' } }, '*'), 100);
      };
    }, SIGNER);
    const [signing] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button').click()]);
    await expect(signing.getByRole('heading', { name: 'One moment' })).toBeVisible();
    await page.waitForTimeout(1_000);
    await expect(signing.getByRole('button')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { heard: unknown[] }).heard)).toEqual([]);

    await page.evaluate((signer) => {
      const frame = document.createElement('iframe');
      frame.src = signer;
      document.body.append(frame);
    }, SIGNER);
    await page.waitForTimeout(1_000);
    expect(await page.frames()[1].evaluate(() => document.querySelector('main') === null).catch(() => true)).toBe(true);
  });

  test('says what it is when opened by itself, and answers no other path', async ({ page }) => {
    await page.goto(SIGNER);
    await expect(page.getByRole('heading', { name: 'This is where Pokter wallets approve payments' })).toBeVisible();
    expect((await page.request.get(`${SIGNER.replace('sign.', '')}/.well-known/webauthn`)).status()).toBe(404);
  });
});
