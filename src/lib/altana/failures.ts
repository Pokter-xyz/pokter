import type { Hex } from 'viem';

/*
 * Reading what Altana's SDK reports when a wallet action fails, in the words
 * a buyer can act on. The SDK's own sentences are written for any app: one
 * tells the reader to create a new wallet, which on Pokter would mean walking
 * away from whatever the old one holds.
 */

interface AltanaFailure {
  code: string;
  relayMessage?: string;
  detail?: string;
}

function altanaFailure(error: unknown): AltanaFailure | null {
  const candidate = error as { name?: unknown; code?: unknown } | null | undefined;
  return candidate?.name === 'AltanaError' && typeof candidate.code === 'string' ? (candidate as AltanaFailure) : null;
}

/**
 * Everything the failure says, for matching a contract's error code. The
 * SDK's `message` is one friendly sentence; the code it was refused with can
 * be in `relayMessage` or `detail` instead.
 */
export function failureText(error: unknown): string {
  const message = (error as { message?: unknown } | null | undefined)?.message;
  const failure = altanaFailure(error);
  return [message, failure?.relayMessage, failure?.detail].filter((part) => typeof part === 'string').join('\n');
}

/** Pokter's sentence for a failure the SDK words badly for a buyer, or null to use the SDK's own. */
export function altanaFailureMessage(error: unknown, action: string): string | null {
  switch (altanaFailure(error)?.code) {
    case 'wallet_unknown_to_relay':
      return `${action} was refused: Altana, the service behind passkey wallets, does not recognise this wallet on this network. Nothing was sent. Keep this wallet, do not send more money to it, and tell Pokter its address.`;
    case 'relay_unreachable':
      return `${action} did not finish: Altana, the service behind passkey wallets, did not answer. If you had already approved it, refresh and check whether it went through before trying again.`;
    default:
      break;
  }
  /* Thrown when Altana refuses a transaction before any block saw it; the SDK's text is for its own log. */
  if (/never\s+reached a block/i.test(failureText(error))) {
    return `${action} was refused before it reached the network, so nothing was sent and no fee was paid. Try again.`;
  }
  return null;
}

/**
 * Stops when the network undid a passkey transaction. The SDK returns that as
 * an ordinary result, hash included, so a hash alone is not success.
 */
export function assertNotUndone(outcome: { status?: string }, action: string): void {
  if (outcome.status !== 'FAILED') return;
  throw new Error(`${action} did not go through: the network undid the transaction. Only its network fee was spent. Try again.`);
}

/** The transaction a passkey action landed in, or why there is none. */
export function landedHash(outcome: { status?: string; transactionHash?: Hex }, action: string, noHash: string): Hex {
  assertNotUndone(outcome, action);
  if (!outcome.transactionHash) throw new Error(noHash);
  return outcome.transactionHash;
}
