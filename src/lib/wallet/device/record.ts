import { isAddress, type Address } from 'viem';

/*
 * What this browser remembers of a device wallet: which passkey opens it, and
 * its public address. Neither can sign anything.
 */
export interface DeviceWalletRecord {
  /** Null when the wallet belongs to the signing page, which keeps this itself (`signer/client.ts`). */
  credentialId: string | null;
  address: Address;
  /** Whether the passkey was backed up to other devices when last used. Null when the browser did not say. */
  synced: boolean | null;
}

const KEY = 'pokter.device-wallet.v1';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const store = (): Store | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

/** Kept for this page too, so a browser that refuses storage still has a wallet until the page closes. */
let unsaved: DeviceWalletRecord | null = null;

export function readRecord(from: Store | null = store()): DeviceWalletRecord | null {
  try {
    const parsed = JSON.parse(from?.getItem(KEY) ?? 'null') as Partial<DeviceWalletRecord> | null;
    if (parsed && (parsed.credentialId === null || (typeof parsed.credentialId === 'string' && parsed.credentialId)) && typeof parsed.address === 'string' && isAddress(parsed.address)) {
      return { credentialId: parsed.credentialId, address: parsed.address, synced: typeof parsed.synced === 'boolean' ? parsed.synced : null };
    }
  } catch {
    /* A damaged entry reads as no wallet; the passkey still opens it. */
  }
  return unsaved;
}

export function saveRecord(record: DeviceWalletRecord, to: Store | null = store()): void {
  unsaved = record;
  try {
    to?.setItem(KEY, JSON.stringify(record));
  } catch {
    /* Private window: kept for this page only. */
  }
}

/** Signs out of this browser. The wallet itself stays with the passkey, which opens it again. */
export function forgetRecord(from: Store | null = store()): void {
  unsaved = null;
  try {
    from?.removeItem(KEY);
  } catch {
    /* Nothing was kept. */
  }
}
