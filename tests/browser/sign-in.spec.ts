import { expect, test, type Page } from '@playwright/test';

import { answerNewOwner } from './support/passkey';

const ADDRESS = '0x1111111111111111111111111111111111111111';

/** A wallet extension that announces itself as real ones do, says no to the first request and yes after. Nothing reaches a real wallet or a chain. */
async function installWallet(page: Page) {
  await answerNewOwner(page);
  await page.route(/publicnode|bnbchain/, (route) => route.abort());
  await page.addInitScript((address) => {
    let asked = 0;
    const provider = {
      on() {},
      removeListener() {},
      async request({ method }: { method: string }) {
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_accounts') return asked > 1 ? [address] : [];
        if (method === 'wallet_requestPermissions') {
          asked += 1;
          if (asked === 1) throw Object.assign(new Error('User rejected the request.'), { code: 4001 });
          return [{ parentCapability: 'eth_accounts', caveats: [{ type: 'restrictReturnedAccounts', value: [address] }] }];
        }
        if (method === 'eth_requestAccounts') return [address];
        throw Object.assign(new Error(`Not answered: ${method}`), { code: 4200 });
      },
    };
    const detail = Object.freeze({ info: { uuid: '11111111-1111-4111-8111-111111111111', name: 'Test Wallet', rdns: 'test.wallet', icon: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg"/%3E' }, provider });
    const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail }));
    window.addEventListener('eip6963:requestProvider', announce);
    announce();
    Object.assign(window, { ethereum: provider });
  }, ADDRESS);
}

const openSignIn = (page: Page) => page.getByRole('button', { name: 'Sign in', exact: true }).first().click();
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Sign in to Pokter' });

test('lists the wallet in this browser by name, and carries it from no to yes', async ({ page }) => {
  await installWallet(page);
  await page.goto('/account');
  await openSignIn(page);
  const wallet = sheet(page).getByRole('button', { name: /^Test Wallet/ });
  await expect(wallet).toHaveCount(1);
  await expect(wallet).toContainText('Installed');

  await wallet.click();
  await expect(page.getByText('Test Wallet did not connect')).toBeVisible();
  await expect(page.getByText(/The request was declined in the wallet/)).toBeVisible();
  await page.getByRole('button', { name: 'Choose another way' }).click();
  await expect(sheet(page).getByRole('heading', { name: 'Sign in to Pokter' })).toBeInViewport();
  await expect(page.getByText('Test Wallet did not connect')).toHaveCount(0);

  await wallet.click();
  await expect(page.getByRole('button', { name: /^Wallet 0x1111/ }).first()).toBeVisible();
  await expect(sheet(page)).toBeHidden();

  await page.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await openSignIn(page);
  await expect(wallet).toContainText('Last used');
});

test('helps somebody with no wallet, and can always be left', async ({ page }) => {
  await page.goto('/account');
  await openSignIn(page);
  await page.getByRole('button', { name: 'I don’t have a wallet' }).press('Enter');
  const help = page.getByRole('dialog', { name: 'Get a wallet' });
  await expect(help.getByRole('link', { name: /^MetaMask/ })).toHaveAttribute('href', 'https://metamask.com/download');
  await expect(help.getByRole('link', { name: /^Trust Wallet/ })).toHaveAttribute('href', 'https://trustwallet.com/download');
  await page.keyboard.press('Tab');
  await expect(help.getByRole('button', { name: 'Other ways to sign in' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(sheet(page).getByRole('link', { name: 'Terms' })).toHaveAttribute('target', '_blank');
  await sheet(page).getByRole('button', { name: 'Close' }).click();
  await expect(sheet(page)).toBeHidden();
  await openSignIn(page);
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toBeHidden();
});

test('is split in two on a wide screen and one column on a phone', async ({ page }) => {
  await page.goto('/account');
  await openSignIn(page);
  const beside = page.getByText('Your money waits until the work is delivered.');
  await expect(beside).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(beside).toBeHidden();
  await expect(sheet(page).getByRole('button', { name: /^Passkey wallet/ })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
