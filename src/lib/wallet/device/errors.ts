import { BaseError } from 'viem';

/*
 * What this wallet throws, in words a person can read.
 *
 * viem replaces an error whose code it knows with its own generic sentence,
 * and asks again when an error has none, which here would mean a second
 * passkey prompt. 4999 is a code it knows nothing about: the sentence reaches
 * the page, once.
 */
export class DeviceWalletError extends BaseError {
  constructor(message: string, readonly code: number = 4999) {
    super(message);
  }
}

/** EIP-1193's own code for a request the person turned down. */
export class Refused extends DeviceWalletError {
  constructor() {
    super('User rejected the request.', 4001);
  }
}

/** The signing page's window went away without a word, so this page cannot say what was done there. */
export class WindowClosed extends Refused {}

/**
 * A payment that stopped before anything was handed to the network, so it is
 * safe to try again. The hire flow keeps a payment locked when it cannot tell
 * (`nothingWasSent`), which only the wallet that signs it can.
 */
export class NothingSent extends DeviceWalletError {
  readonly nothingSent = true;
}

/** An error and what caused it, outermost first. */
function chainOf(error: unknown): Partial<Error & { nothingSent: boolean }>[] {
  const chain: Partial<Error & { nothingSent: boolean }>[] = [];
  for (let at = error; at && typeof at === 'object' && chain.length < 8; at = (at as { cause?: unknown }).cause) chain.push(at);
  return chain;
}

/** Whether the wallet itself said nothing was sent, under whatever its callers wrapped the error in. */
export const nothingWasSent = (error: unknown): boolean => chainOf(error).some((one) => one.nothingSent === true);

/** What stopped a payment before it was sent, for the person who asked for it. */
export function whyNotSent(error: unknown): Error {
  if (error instanceof Refused || error instanceof NothingSent) return error;
  if (error instanceof DeviceWalletError) return new NothingSent(error.shortMessage, error.code);
  const said = chainOf(error).map((one) => `${one.name} ${one.message}`).join(' ');
  if (/insufficient funds/i.test(said)) return new NothingSent('This wallet does not hold enough for that and the network fee. Nothing was sent.');
  if (/revert/i.test(said)) return new NothingSent('The contract would refuse this right now, so nothing was sent and no fee was spent. Reload the page and try again.');
  return new NothingSent('Your passkey wallet could not reach the network, so nothing was sent. Try again in a moment.');
}
