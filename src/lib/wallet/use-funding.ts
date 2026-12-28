'use client';

import { useQuery } from '@tanstack/react-query';
import { parseUnits, type Address } from 'viem';

import { ALTANA_CLIENT_OPTIONS } from '@/lib/altana/client-options';
import { correctedErc8183Addresses } from '@/lib/erc8183/addresses';
import { feeCover } from '@/lib/wallet/network-fee';
import { WALLET_NETWORK, walletNetworkFor } from '@/lib/wallet/passkey';
import { useNetworkFee } from '@/lib/wallet/use-network-fee';
import { createClient } from '@altananetwork/sdk';

/**
 * Whether a wallet can actually pay for a job, as one answer.
 *
 * The readiness panel worked this out and so did the hire form, from two
 * copies of the same query and the same thresholds. Two copies of a rule
 * about money is one rule and one bug waiting, so both now read this.
 *
 * `known` is the part callers most need and most easily forget: until the
 * balances resolve, "not funded" and "we have not looked yet" are the same
 * shape, and showing somebody a faucet because a request is in flight is
 * the same mistake as showing it when they are already funded.
 */
export function useWalletFunding(
  address: Address | null | undefined,
  requiredBudgetU: number,
  chainId: number = WALLET_NETWORK.chainId,
  /*
   * A hire in another token (USDT): the balance is read in that token and
   * measured against exactly the signed amount, not against a $U budget.
   */
  tokenHire?: { address: Address; requiredRaw: bigint } | null,
  /** A passkey wallet's fee is set by its relay; a browser wallet's by the network. */
  passkey = true,
) {
  const paymentToken = tokenHire?.address ?? correctedErc8183Addresses(chainId).paymentToken;

  const balance = useQuery({
    queryKey: ['wallet-funding', chainId, address, paymentToken, requiredBudgetU, tokenHire?.requiredRaw.toString() ?? null],
    queryFn: () =>
      createClient({ ...ALTANA_CLIENT_OPTIONS, chains: [walletNetworkFor(chainId)] }).balances({ wallet: address!, tokens: [paymentToken] }),
    enabled: Boolean(address),
    refetchInterval: 30_000,
  });

  const token = balance.data?.tokens?.[0];
  const native = balance.data?.native;
  const budgetRaw = tokenHire ? tokenHire.requiredRaw : parseUnits(String(requiredBudgetU), 18);

  const feeMinimum = useNetworkFee(chainId, { passkey, enabled: Boolean(address) });
  const gas = feeCover(balance.isSuccess ? native : null, feeMinimum);
  const gasKnown = gas !== 'unknown';
  const paymentKnown = balance.isSuccess && Boolean(token?.ok);
  const gasReady = gas === 'enough';
  const paymentReady = Boolean(token?.ok && token.raw >= budgetRaw);

  return {
    connected: Boolean(address),
    known: gasKnown && paymentKnown,
    gasKnown,
    paymentKnown,
    gasReady,
    paymentReady,
    gasLow: gas === 'low',
    /** What to hold for the network fee, or null while the network's price is unknown. */
    feeMinimum,
    paymentLow: paymentKnown && !paymentReady,
    allReady: gasReady && paymentReady,
    native,
    token,
    budgetRaw,
    query: balance,
  };
}
