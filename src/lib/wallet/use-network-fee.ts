'use client';

import { useQuery } from '@tanstack/react-query';
import { createPublicClient, fallback, http } from 'viem';
import { bsc, bscTestnet } from 'viem/chains';

import { browserRpcUrls } from './browser-rpc';
import { networkFeeMinimum, PASSKEY_MINIMUM } from './network-fee';

/**
 * What a wallet needs for network fees on a chain, at the price it charges
 * now. `null` until that is known, and while it cannot be read.
 */
export function useNetworkFee(chainId: number | null, { passkey, enabled = true }: { passkey: boolean; enabled?: boolean }): bigint | null {
  const price = useQuery({
    queryKey: ['gas-price', chainId],
    queryFn: () => {
      const chain = chainId === 56 ? bsc : bscTestnet;
      return createPublicClient({ chain, transport: fallback(browserRpcUrls(chain.id, chain.rpcUrls.default.http[0]).map((url) => http(url))) }).getGasPrice();
    },
    enabled: enabled && !passkey && chainId !== null,
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
  return passkey ? PASSKEY_MINIMUM : networkFeeMinimum(price.data);
}
