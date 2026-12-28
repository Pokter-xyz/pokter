import { bytesToHex, type Hex } from 'viem';
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';

/*
 * A wallet key from a passkey.
 *
 * WebAuthn's PRF extension has a passkey answer a fixed question with 32
 * bytes only it can produce, after Face ID, a fingerprint or the device PIN.
 * The same passkey gives the same bytes on every device it syncs to, so the
 * wallet comes back wherever the passkey does. HKDF-SHA256 turns the bytes
 * into a secp256k1 key.
 *
 * The three strings below are fixed for good: changing any of them gives
 * every existing passkey a different, empty wallet.
 */
const QUESTION = 'pokter.xyz/device-wallet/v1';
const SALT = 'pokter-device-wallet';
const PURPOSE = 'secp256k1/v1';

const CURVE_ORDER = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const utf8 = (text: string) => new TextEncoder().encode(text);

/** The question every device wallet's passkey is asked. */
export async function prfQuestion(): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(QUESTION)));
}

type Stretch = (answer: Uint8Array<ArrayBuffer>, purpose: string) => Promise<Uint8Array>;

const hkdf: Stretch = async (answer, purpose) => {
  const material = await crypto.subtle.importKey('raw', answer, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: utf8(SALT), info: utf8(PURPOSE + purpose) }, material, 256));
};

/** The private key a passkey's answer stands for. A value outside the curve's range, which is all but impossible, is stretched again. */
export async function keyFromAnswer(answer: Uint8Array<ArrayBuffer>, stretch: Stretch = hkdf): Promise<Hex> {
  if (answer.length !== 32) throw new Error('A passkey answers with 32 bytes; this one did not.');
  for (const attempt of ['', '#1', '#2']) {
    const key = bytesToHex(await stretch(answer, attempt));
    const value = BigInt(key);
    if (value > 0n && value < CURVE_ORDER) return key;
  }
  throw new Error('No valid key could be made from this passkey.');
}

/** The account for one signature. The answer is wiped here; the caller drops the account when it has signed. */
export async function accountFromAnswer(answer: Uint8Array<ArrayBuffer>): Promise<PrivateKeyAccount> {
  try {
    return privateKeyToAccount(await keyFromAnswer(answer));
  } finally {
    answer.fill(0);
  }
}
