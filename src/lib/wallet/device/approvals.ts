import type { PrivateKeyAccount } from 'viem/accounts';

import type { BatchCall } from './batch';

/*
 * Requests waiting for the person to approve them.
 *
 * The provider asks, the approval sheet shows, and only an Approve press
 * opens the passkey. With no sheet on the page a request is refused: this
 * wallet never signs something nobody was shown.
 */
export type SignRequest =
  | { kind: 'calls'; chainId: number; calls: BatchCall[]; feeWei: bigint; balanceWei: bigint; /** The first batch from this address also names the delegator. */ delegates: boolean }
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

/** EIP-1193's code for a request the person turned down. */
export class Refused extends Error {
  readonly code = 4001;
  constructor() {
    super('User rejected the request.');
  }
}

let entries: Entry[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

/** The sheet subscribes while it is on the page; that is also how a request knows somebody will see it. */
export function subscribeToRequests(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) for (const entry of entries.splice(0)) entry.reject(new Refused());
  };
}

export function waitingRequest(): Waiting | null {
  return entries[0] ?? null;
}

export function askToSign<T>(request: SignRequest, sign: (account: PrivateKeyAccount) => Promise<T>): Promise<T> {
  if (listeners.size === 0) return Promise.reject(new Error('Your passkey wallet cannot ask for approval on this page. Reload it and try again.'));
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
