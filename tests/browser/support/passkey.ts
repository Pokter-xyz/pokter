import { expect, type Page } from '@playwright/test';

/** What the browser keeps of a passkey wallet. */
const RECORD = 'pokter.device-wallet.v1';

/** Each run makes a new address. The registry's recording has no answer for it, and one unanswered read stops the server asking for anything else. */
export async function answerNewOwner(page: Page) {
  await page.route('**/api/builders/agents*', (route) => route.fulfill({ json: { agents: [], unavailable: [] } }));
}

/**
 * A phone's fingerprint reader, stood in for by Chromium: it makes passkeys,
 * answers every prompt as its owner, and gives each passkey its own secret
 * (WebAuthn's PRF), unless told it cannot.
 */
export async function addPasskeyDevice(page: Page, { secrets = true, synced = true }: { secrets?: boolean; synced?: boolean } = {}) {
  await answerNewOwner(page);
  const session = await page.context().newCDPSession(page);
  await session.send('WebAuthn.enable');
  const { authenticatorId } = await session.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, hasPrf: secrets,
      isUserVerified: true, automaticPresenceSimulation: true, defaultBackupEligibility: synced, defaultBackupState: synced,
    },
  });
  return {
    /** A passkey made for this site by something else, as Pokter's older wallets were. */
    addOtherPasskey: async () => {
      const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
      const privateKey = Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64');
      const random = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
      await session.send('WebAuthn.addCredential', { authenticatorId, credential: { credentialId: random(), isResidentCredential: true, rpId: 'localhost', privateKey, userHandle: random(), signCount: 1 } });
    },
  };
}

/** Opens the sign-in window at the passkey wallet and presses one of its two buttons. */
export async function choosePasskeyWallet(page: Page, button: 'Create a passkey wallet' | 'I already have one') {
  await page.getByRole('button', { name: /^(Sign in|Connect wallet)$/ }).first().click();
  await page.getByRole('button', { name: /^Passkey wallet/ }).click();
  await page.getByRole('button', { name: button }).click();
}

/** The connected passkey wallet's address, once the header shows one. */
export async function passkeyAddress(page: Page): Promise<`0x${string}`> {
  await expect(page.getByRole('button', { name: /^Wallet 0x/ }).first()).toBeVisible();
  return JSON.parse((await page.evaluate((key) => localStorage.getItem(key), RECORD))!).address;
}

export const keptRecord = (page: Page) => page.evaluate((key) => localStorage.getItem(key), RECORD);
