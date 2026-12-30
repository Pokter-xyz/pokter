'use client';

import { privateKeyToAddress, type PrivateKeyAccount } from 'viem/accounts';

import { passkeyRpId } from '@/lib/wallet/passkey-rp';

import { accountFromAnswer, keyFromAnswer, prfQuestion } from './derive';
import { readFlags, isDeviceWalletUser, newUserHandle, toBase64Url, fromBase64Url } from './credential';
import { saveRecord, type DeviceWalletRecord } from './record';

/** The device or browser cannot make a key from a passkey, so it cannot hold this wallet. */
export class NoDeviceKey extends Error {
  constructor() {
    super('This device’s passkeys cannot hold a wallet. Use a wallet app, or try Chrome or Safari on a recent phone.');
  }
}

/** The passkey chosen belongs to a Pokter wallet of the older kind, which opens another way. */
export class OlderPasskey extends Error {
  constructor() {
    super('That passkey opens your older test wallet, which works differently.');
  }
}

/** Whether to offer the wallet: false only when the browser itself says it cannot. */
export async function canHoldDeviceWallet(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential || !window.isSecureContext) return false;
  const ask = (window.PublicKeyCredential as unknown as { getClientCapabilities?: () => Promise<Record<string, boolean>> }).getClientCapabilities;
  const said = await ask?.call(window.PublicKeyCredential).catch(() => null);
  return said?.['extension:prf'] !== false;
}

const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));
const bytes = (source: BufferSource) => new Uint8Array(source instanceof ArrayBuffer ? source : source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength)) as Uint8Array<ArrayBuffer>;

interface Answer {
  answer: Uint8Array<ArrayBuffer>;
  credentialId: string;
  synced: boolean | null;
}

/** One passkey prompt. `credentialId` null lets the person choose among this site's passkeys. */
async function askPasskey(credentialId: string | null): Promise<Answer> {
  const credential = (await navigator.credentials.get({
    publicKey: {
      challenge: random(32),
      rpId: passkeyRpId(),
      userVerification: 'required',
      ...(credentialId ? { allowCredentials: [{ type: 'public-key' as const, id: fromBase64Url(credentialId) }] } : {}),
      extensions: { prf: { eval: { first: await prfQuestion() } } },
    },
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error('No passkey was chosen.');
  const response = credential.response as AuthenticatorAssertionResponse;
  if (!credentialId && !isDeviceWalletUser(response.userHandle)) throw new OlderPasskey();
  const first = credential.getClientExtensionResults().prf?.results?.first;
  if (!first) throw new NoDeviceKey();
  return { answer: bytes(first), credentialId: toBase64Url(credential.rawId), synced: readFlags(response.authenticatorData).synced };
}

async function remember({ answer, credentialId, synced }: Answer): Promise<DeviceWalletRecord> {
  const { address } = await accountFromAnswer(answer);
  const record = { credentialId, address, synced };
  saveRecord(record);
  return record;
}

/** Makes a passkey and the wallet it opens. Some devices answer at once; the rest are asked a second time. */
export async function createDeviceWallet(now = new Date()): Promise<DeviceWalletRecord> {
  const name = `Pokter wallet, ${now.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge: random(32),
      rp: { id: passkeyRpId(), name: 'Pokter' },
      user: { id: newUserHandle(), name, displayName: name },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
      extensions: { prf: { eval: { first: await prfQuestion() } } },
    },
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error('No passkey was made.');
  const prf = credential.getClientExtensionResults().prf;
  if (prf?.enabled === false) throw new NoDeviceKey();
  const credentialId = toBase64Url(credential.rawId);
  const first = prf?.results?.first;
  if (!first) return remember(await askPasskey(credentialId));
  const response = credential.response as AuthenticatorAttestationResponse;
  return remember({ answer: bytes(first), credentialId, synced: readFlags(response.getAuthenticatorData()).synced });
}

/** Opens a wallet this browser does not know from its passkey, on any device the passkey reached. */
export async function openDeviceWallet(): Promise<DeviceWalletRecord> {
  return remember(await askPasskey(null));
}

/** One prompt, then the account for one signature. Refused when the passkey opens any other wallet than the one on screen. */
export async function unlock(record: DeviceWalletRecord): Promise<PrivateKeyAccount> {
  const { answer, credentialId, synced } = await askPasskey(record.credentialId);
  const account = await accountFromAnswer(answer);
  if (account.address !== record.address) throw new Error('That passkey opens a different wallet. Nothing was signed.');
  if (credentialId !== record.credentialId || (synced !== null && synced !== record.synced)) saveRecord({ ...record, credentialId, synced: synced ?? record.synced });
  return account;
}

/** One prompt, then the private key itself, for its owner to keep. */
export async function revealKey(record: DeviceWalletRecord): Promise<`0x${string}`> {
  const { answer } = await askPasskey(record.credentialId);
  try {
    const key = await keyFromAnswer(answer);
    if (privateKeyToAddress(key) !== record.address) throw new Error('That passkey opens a different wallet, so its key is not shown.');
    return key;
  } finally {
    answer.fill(0);
  }
}
