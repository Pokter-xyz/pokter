import type { Address } from 'viem';
import type { PrivateKeyAccount } from 'viem/accounts';

import type { BatchCall } from './batch';
import { DeviceWalletError, Refused } from './errors';

/*
 * Requests waiting for the person to approve them.
 *
 * The provider asks, the approval sheet shows, and only an Approve press
 * opens the passkey. With no sheet on the page a request is refused: this
 * wallet never signs something nobody was shown.
 */
export type SignRequest =
  | { kind: 'calls'; chainId: number; calls: BatchCall[]; feeWei: bigint; balanceWei: bigint; /** The token of the job these pay for, read from the escrow. Null when they pay for none. */ jobToken: Address | null }
  | { kind: 'message'; chainId: number; message: string }
  | { kind: 'typed-data'; chainId: number; typed: Record<string, unknown> };

export interface Waiting {
  id: number;
  request: SignRequest;
}

interface Entry extends Waiting {
  sign: (account: PrivateKeyAccount) => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}


type Screen = (waiting: Waiting | null) => void;

let entries: Entry[] = [];
let nextId = 1;
/* A page can hold two wallet areas, the header's and its own. The first shows requests; the others stay blank. */
let screens: Screen[] = [];
const changed = () => screens.forEach((show, index) => show(index === 0 ? waitingRequest() : null));

/** The approval sheet registers while it is on the page, which is also how a request knows somebody will see it. */
export function showRequestsOn(screen: Screen): () => void {
  screens = [...screens, screen];
  changed();
  return () => {
    screens = screens.filter((one) => one !== screen);
    if (screens.length === 0) for (const entry of entries.splice(0)) entry.reject(new Refused());
    changed();
  };
}

export function waitingRequest(): Waiting | null {
  return entries[0] ?? null;
}

export function askToSign<T>(request: SignRequest, sign: (account: PrivateKeyAccount) => Promise<T>): Promise<T> {
  if (screens.length === 0) return Promise.reject(new DeviceWalletError('Your passkey wallet cannot ask for approval on this page. Reload it and try again.'));
  return new Promise<T>((resolve, reject) => {
    entries.push({ id: nextId++, request, sign, resolve: resolve as (value: unknown) => void, reject });
    changed();
  });
}

function take(id: number): Entry | null {
  const entry = entries.find((one) => one.id === id) ?? null;
  entries = entries.filter((one) => one.id !== id);
  return entry;
}

export function refuse(id: number): void {
  take(id)?.reject(new Refused());
  changed();
}

/**
 * Opens the passkey, then signs. A passkey prompt that was closed or opened
 * the wrong wallet throws to the sheet, which stays up so the person can try
 * again; once the key was used, the request is over either way.
 */
export async function approve(id: number, unlock: () => Promise<PrivateKeyAccount>): Promise<void> {
  const account = await unlock();
  const entry = take(id);
  if (!entry) return;
  try {
    entry.resolve(await entry.sign(account));
  } catch (error) {
    entry.reject(error as Error);
  } finally {
    changed();
  }
}
