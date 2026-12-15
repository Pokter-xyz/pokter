import { formatUnits } from 'viem';

/**
 * Whether a wallet can pay for a hire before any of its calls go out.
 *
 * `hireAgent` already refuses to submit a batch the wallet cannot pay for,
 * on the grounds that a bare revert from the relay is not diagnosable and
 * "you need the token" is cheap to establish beforehand. The board hire
 * never applied that, and the order of the calls makes the omission worse
 * than a late error: an ERC-20 `approve` succeeds on a balance of zero, and
 * so do creating the job, registering it with the dispute router and
 * setting its budget. A holder with none of the token therefore confirms
 * four calls, pays gas on each, and only learns at the fifth that they were
 * never able to fund it — with an allowance left standing and a job on
 * chain that nobody will deliver.
 *
 * So the shortfall is read once, before the first call, and said in the
 * amounts the holder has to act on.
 *
 * Gas is checked too, because a hire that stops halfway for want of gas
 * leaves the same mess. The requirement is computed from the live gas
 * price rather than fixed: a fixed floor in BNB either blocks wallets that
 * can afford the calls several times over, or passes wallets that cannot,
 * depending on what gas costs that day.
 */

/** The five calls, as measured on BNB Chain, with room for the estimator being wrong. */
export const HIRE_GAS_UNITS = 1_000_000n;

/**
 * How far the gas price may rise before a hire that passed this check runs
 * out of gas part-way. Three, because the calls are sent minutes apart by
 * hand, not in one block.
 */
export const GAS_PRICE_MARGIN = 3n;

export interface FundsHeld {
  /** The proposal's token, in its own smallest unit. */
  token: bigint;
  /** Native BNB, in wei. */
  bnb: bigint;
  /** Wei per gas unit, as the chain reports it now. */
  gasPrice: bigint;
}

export interface FundsNeeded {
  /** The agent's signed price, in the token's smallest unit. */
  price: bigint;
  decimals: number;
  symbol: string;
}

export type FundsVerdict =
  | { ok: true }
  | {
      ok: false;
      /**
       * What the five calls need in BNB, whether or not gas is the
       * shortfall.
       *
       * Said even when the wallet has gas enough today, because the way
       * out of a token shortfall is usually to swap BNB for the token: a
       * holder who swaps without knowing this figure can spend their way
       * from one shortfall into the other and be turned back a second
       * time.
       */
      gasBudget: string;
      /** How much more of the payment token is needed, formatted. Absent when only gas is short. */
      token?: { short: string; held: string; price: string; symbol: string };
      /** How much more BNB is needed for the calls, formatted. Absent when only the token is short. */
      gas?: { short: string; held: string; need: string };
    };

/** What the wallet must hold in BNB for all five calls, at the current gas price. */
export function gasNeeded(gasPrice: bigint): bigint {
  return HIRE_GAS_UNITS * gasPrice * GAS_PRICE_MARGIN;
}

/**
 * Enough, or what is missing.
 *
 * Pure, so the wording a holder reads is tested without a chain. Both
 * shortfalls are reported together: telling someone to find the token and
 * then, a fetch later, that they also need gas wastes the trip.
 */
export function fundsVerdict(held: FundsHeld, needed: FundsNeeded): FundsVerdict {
  const bnb = gasNeeded(held.gasPrice);
  const shortToken = needed.price > held.token;
  const shortGas = bnb > held.bnb;
  if (!shortToken && !shortGas) return { ok: true };

  const amount = (value: bigint) => formatUnits(value, needed.decimals);
  return {
    ok: false,
    gasBudget: formatUnits(bnb, 18),
    ...(shortToken
      ? {
          token: {
            short: amount(needed.price - held.token),
            held: amount(held.token),
            price: amount(needed.price),
            symbol: needed.symbol,
          },
        }
      : {}),
    ...(shortGas
      ? {
          gas: {
            short: formatUnits(bnb - held.bnb, 18),
            held: formatUnits(held.bnb, 18),
            need: formatUnits(bnb, 18),
          },
        }
      : {}),
  };
}
