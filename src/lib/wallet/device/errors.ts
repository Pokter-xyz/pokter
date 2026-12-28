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
