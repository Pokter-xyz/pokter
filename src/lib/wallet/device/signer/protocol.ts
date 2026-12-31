import { isAddress, isHex, type Address, type Hex } from 'viem';

import { DeviceWalletError, nothingWasSent, NothingSent, Refused } from '../errors';

/*
 * What the site and the signing page say to each other.
 *
 * The site sends one ask to each window it opens and gets one answer. The
 * signing page trusts nothing in an ask but its meaning: it reads the chain,
 * describes the payment and applies the limit for itself.
 */

const VERSION = 'pokter-sign/1';

/** The wallet requests that need the key. Everything else the site answers without it. */
export const SIGNING_METHODS: ReadonlySet<string> = new Set(['eth_sendTransaction', 'wallet_sendCalls', 'personal_sign', 'eth_signTypedData_v4']);

export type Ask =
  | { kind: 'create' }
  | { kind: 'open' }
  /** Show the owner their key, on the signing page. It is never sent back. */
  | { kind: 'key'; wallet: Address }
  | { kind: 'sign'; wallet: Address; chainId: number; method: string; params: unknown[] };

export type Reply =
  | { kind: 'ready' }
  /** The transaction is signed and about to reach the network. From here a closed window does not mean nothing was sent. */
  | { kind: 'sending'; hash: Hex }
  | { kind: 'done'; result: unknown }
  | { kind: 'failed'; error: WireError };

export interface WireError { message: string; code: number; nothingSent: boolean }
/** The answer to `create` and `open`. */
export interface OpenedWallet { address: Address; synced: boolean | null }

/** The site has the answer. Until it says so, the signing page keeps its window open and says the answer again. */
export const HEARD = { kind: 'heard' } as const;

export const wrap = (body: Ask | Reply | typeof HEARD) => ({ pokter: VERSION, body });

function unwrap(data: unknown): Record<string, unknown> | null {
  const { pokter, body } = (data && typeof data === 'object' ? data : {}) as { pokter?: unknown; body?: unknown };
  return pokter === VERSION && body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
}

export const isHeard = (data: unknown): boolean => unwrap(data)?.kind === 'heard';

/** An ask, or null for anything else a window may be sent. */
export function readAsk(data: unknown): Ask | null {
  const body = unwrap(data);
  if (body?.kind === 'create' || body?.kind === 'open') return { kind: body.kind };
  const wallet = body?.wallet;
  if (typeof wallet !== 'string' || !isAddress(wallet)) return null;
  if (body?.kind === 'key') return { kind: 'key', wallet };
  const { chainId, method, params } = body as Record<string, unknown>;
  if (body?.kind !== 'sign' || typeof chainId !== 'number' || typeof method !== 'string' || !SIGNING_METHODS.has(method) || !Array.isArray(params)) return null;
  return { kind: 'sign', wallet, chainId, method, params };
}

export function readReply(data: unknown): Reply | null {
  const body = unwrap(data);
  switch (body?.kind) {
    case 'ready':
      return { kind: 'ready' };
    case 'sending':
      return isHex(body.hash) ? { kind: 'sending', hash: body.hash } : null;
    case 'done':
      return { kind: 'done', result: body.result };
    case 'failed': {
      const error = (body.error ?? {}) as Partial<WireError>;
      return { kind: 'failed', error: { message: String(error.message ?? ''), code: Number(error.code) || 4999, nothingSent: error.nothingSent === true } };
    }
    default:
      return null;
  }
}

export function readOpened(result: unknown): OpenedWallet {
  const { address, synced } = (result ?? {}) as Partial<OpenedWallet>;
  if (typeof address !== 'string' || !isAddress(address)) throw new DeviceWalletError('The signing page did not say which wallet it opened. Try again.');
  return { address, synced: typeof synced === 'boolean' ? synced : null };
}

export function toWire(error: unknown): WireError {
  const { shortMessage, message, code } = (error ?? {}) as { shortMessage?: string; message?: string; code?: unknown };
  return { message: shortMessage ?? message ?? 'The signing page could not do that.', code: typeof code === 'number' ? code : 4999, nothingSent: nothingWasSent(error) };
}

/** The error as the wallet on this page would have thrown it, so callers need not know where it was signed. */
export function fromWire({ message, code, nothingSent }: WireError): Error {
  if (code === 4001) return new Refused();
  return nothingSent ? new NothingSent(message, code) : new DeviceWalletError(message, code);
}
