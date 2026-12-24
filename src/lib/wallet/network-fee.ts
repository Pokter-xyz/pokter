import { formatUnits, parseEther, type PublicClient } from 'viem';

/**
 * How much native token a wallet needs for the network fees of what it is
 * about to do.
 *
 * It was 0.002 BNB, written into six files. At the gas price of 24 December
 * 2026 (0.05 gwei) a whole hire cost between 0.00005 and 0.00013, so buyers
 * who hold stablecoins and a little BNB were told they could not pay a fee
 * they could pay many times over. The fee is gas times a price that moves, so
 * the limit is now worked out from the price the network gives.
 */

/**
 * The gas a hire or a registration can need, all its transactions together.
 *
 * The brief is stored on chain, so its length is most of the cost. Funded
 * hires on both networks used up to 1.53 million; the longest brief the page
 * takes, with a swap before it, used 2.52 million on a fork of BNB Chain
 * (tests/fork/pay-with.fork.mts). The rest is for the limit Pokter asks for,
 * 30% above each estimate (`gas.ts`): a wallet refuses when it cannot cover
 * the limit, not the use. Publishing an agent with the longest description
 * Studio takes is 1.33 million.
 */
export const WALLET_GAS = 3_000_000n;

/**
 * How far the gas price may rise before a wallet that passed this check
 * runs out part-way. Three, because the transactions are approved minutes
 * apart by hand, not in one block, and because a wallet may offer more than
 * the network asks.
 */
export const GAS_PRICE_MARGIN = 3n;

/** What is asked for when the network's price could not be read: far above any fee seen, so it never passes a wallet that is short. */
export const UNPRICED_MINIMUM = parseEther('0.002');

/**
 * A passkey wallet pays through a relay that sets its own price, not the
 * network's, so its limit stays fixed. It is also where Pokter starts
 * paying the fee for the buyer (`sponsor.ts`).
 */
export const PASSKEY_MINIMUM = parseEther('0.002');

/** What a browser wallet needs at this gas price, or null when there is no price to go by. */
export function networkFeeMinimum(gasPrice: bigint | null | undefined): bigint | null {
  return gasPrice ? WALLET_GAS * gasPrice * GAS_PRICE_MARGIN : null;
}

/** The same, read now, for a check that has to answer either way. */
export async function readNetworkFeeMinimum(read: Pick<PublicClient, 'getGasPrice'>): Promise<bigint> {
  return networkFeeMinimum(await read.getGasPrice().catch(() => null)) ?? UNPRICED_MINIMUM;
}

/**
 * Whether a balance covers the fee.
 *
 * Without a price, a balance above any fee seen is still enough, and one
 * below it is unknown rather than low: nobody is told they are short on the
 * strength of a read that failed.
 */
export function feeCover(balance: bigint | null | undefined, minimum: bigint | null): 'enough' | 'low' | 'unknown' {
  if (balance === null || balance === undefined) return 'unknown';
  if (minimum === null) return balance >= UNPRICED_MINIMUM ? 'enough' : 'unknown';
  return balance >= minimum ? 'enough' : 'low';
}

/** A fee as an amount to hold: rounded up to four places, so holding what is said is always enough. */
export function feeLabel(minimum: bigint): string {
  const unit = 10n ** 14n;
  return formatUnits(((minimum + unit - 1n) / unit) * unit, 18);
}

/** A native balance beside that limit: rounded down, so a short wallet never reads as holding it. */
export function nativeHeldLabel(balance: bigint): string {
  return (Number(balance / 10n ** 14n) / 10_000).toFixed(4);
}
