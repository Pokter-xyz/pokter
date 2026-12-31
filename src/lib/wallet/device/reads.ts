import { createPublicClient, decodeFunctionData, fallback, http, type Address, type PublicClient } from 'viem';
import { bsc, bscTestnet } from 'viem/chains';

import { COMMERCE_TOKEN_ABI } from '@/lib/erc8183/hire-calls';
import { browserRpcUrls } from '@/lib/wallet/browser-rpc';

import type { BatchCall } from './batch';

const clients = new Map<number, PublicClient>();

/** The reader the wallet prices and sends with, over the same nodes as the rest of the page. */
export function deviceClient(chainId: number): PublicClient {
  const made = clients.get(chainId);
  if (made) return made;
  const chain = chainId === 56 ? bsc : bscTestnet;
  const client = createPublicClient({ chain, transport: fallback(browserRpcUrls(chainId, chain.rpcUrls.default.http[0]).map((url) => http(url))) }) as PublicClient;
  clients.set(chainId, client);
  return client;
}

/** A lone payment names a job and an amount but not the token, so the escrow is asked which one. */
export async function jobTokenOf(chainId: number, commerce: Address, calls: readonly BatchCall[]): Promise<Address | null> {
  if (calls.length !== 1 || calls[0].to.toLowerCase() !== commerce.toLowerCase()) return null;
  try {
    const { functionName, args } = decodeFunctionData({ abi: COMMERCE_TOKEN_ABI, data: calls[0].data });
    if (functionName !== 'fund' && functionName !== 'setBudget') return null;
    return await deviceClient(chainId).readContract({ address: commerce, abi: COMMERCE_TOKEN_ABI, functionName: 'jobPaymentToken', args: [args[0]] });
  } catch {
    return null;
  }
}
