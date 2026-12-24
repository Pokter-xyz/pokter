'use client';

import { useQuery } from '@tanstack/react-query';
import { createPublicClient, http, type Address } from 'viem';
import { bsc, bscTestnet } from 'viem/chains';

import { feeCover, networkFeeMinimum, PASSKEY_MINIMUM } from './network-fee';

export type ChainFunding = {
  /** null while unknown — not the same as zero, and must not be drawn as it. */
  funded: boolean | null;
  balance: bigint | null;
  /** What minting an identity and writing its profile needs, or null when the network gave no price. */
  minimum: bigint | null;
};

/**
 * Whether a wallet can pay for a transaction on each identity chain.
 *
 * Read for both chains at once because the choice between them is made in
 * one control: a builder picking where to publish is really asking which
 * one they can afford, and answering that for only the selected chain
 * makes them switch to find out.
 *
 * Unknown is carried through rather than collapsed into false. Drawing an
 * unfunded warning over a request still in flight tells somebody to go and
 * find a faucet they may not need.
 */
export function useChainFunding(address: Address | null | undefined, passkey: boolean): {
  56: ChainFunding;
  97: ChainFunding;
} {
  const read = useQuery({
    queryKey: ['identity-chain-funding', address],
    enabled: Boolean(address),
    refetchInterval: 30_000,
    queryFn: async () => {
      const reads = await Promise.all(
        ([bsc, bscTestnet] as const).map(async (chain) => {
          const client = createPublicClient({ chain, transport: http() });
          const [balance, gasPrice] = await Promise.all([
            client.getBalance({ address: address! }).catch(() => null),
            client.getGasPrice().catch(() => null),
          ]);
          return { balance, gasPrice };
        }),
      );
      return { 56: reads[0], 97: reads[1] };
    },
  });

  const at = (chainId: 56 | 97): ChainFunding => {
    const balance = read.data?.[chainId].balance ?? null;
    const minimum = passkey ? PASSKEY_MINIMUM : networkFeeMinimum(read.data?.[chainId].gasPrice);
    const cover = feeCover(balance, minimum);
    return { funded: cover === 'unknown' ? null : cover === 'enough', balance, minimum };
  };

  return { 56: at(56), 97: at(97) };
}
