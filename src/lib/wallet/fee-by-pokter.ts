import { PASSKEY_MINIMUM } from './network-fee';

export interface FeeCase {
  /** `older` is the passkey wallet Altana runs; `device` is the one whose key the passkey makes. */
  wallet: 'older' | 'device' | 'other';
  /** Pokter's top-up wallet is on this hire's network, and has enough to give. */
  sponsored: boolean;
  /** The hire is paid in $U: the server tops up only a wallet that holds some. */
  paysInU: boolean;
  /** Too little for this hire's network fee, once the balance and the price are known. */
  gasLow: boolean;
  native: bigint | undefined;
}

/**
 * Whether Pokter tops this wallet up when it is short of the network fee.
 * The server decides again when it is asked (`sponsor.ts`), and leaves alone
 * any wallet holding `PASSKEY_MINIMUM`, however high the fee goes.
 */
export function pokterCoversFee({ wallet, sponsored, paysInU, gasLow, native }: FeeCase): boolean {
  if (wallet === 'other' || !sponsored || !paysInU) return false;
  return wallet === 'older' || (gasLow && native !== undefined && native < PASSKEY_MINIMUM);
}
