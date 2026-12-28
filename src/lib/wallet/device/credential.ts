/*
 * The parts of a passkey Pokter reads for a device wallet: which kind of
 * wallet it opens, and whether it is backed up.
 */

/**
 * Written into every device wallet's passkey. Pokter's older passkey wallets
 * share the same site, so the browser lists both kinds together, and opening
 * one as the other would show its owner an empty wallet.
 */
const MARK = new TextEncoder().encode('pokter-device-1:');

export function newUserHandle(random: Uint8Array = crypto.getRandomValues(new Uint8Array(16))): Uint8Array<ArrayBuffer> {
  const handle = new Uint8Array(MARK.length + random.length);
  handle.set(MARK);
  handle.set(random, MARK.length);
  return handle;
}

export function isDeviceWalletUser(handle: ArrayBuffer | null | undefined): boolean {
  if (!handle || handle.byteLength <= MARK.length) return false;
  const bytes = new Uint8Array(handle);
  return MARK.every((byte, index) => bytes[index] === byte);
}

/** Byte 32 of WebAuthn's authenticator data holds the flags; 0x10 says the passkey is backed up now. */
export function readFlags(authenticatorData: ArrayBuffer | null | undefined): { synced: boolean | null } {
  if (!authenticatorData || authenticatorData.byteLength < 37) return { synced: null };
  return { synced: (new Uint8Array(authenticatorData)[32] & 0x10) !== 0 };
}

export function toBase64Url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (letter) => letter.charCodeAt(0));
}
