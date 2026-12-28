import { createPublicClient, decodeFunctionData, fallback, getAddress, http, type Address, type PublicClient } from 'viem';
import { bsc, bscTestnet } from 'viem/chains';
import { createConnector } from 'wagmi';

import { correctedErc8183Addresses } from '@/lib/erc8183/addresses';
import { COMMERCE_TOKEN_ABI } from '@/lib/erc8183/hire-calls';
import { PANCAKE_V3_SWAP_ROUTER } from '@/lib/pancakeswap/swap';
import { IDENTITY_REGISTRY, REPUTATION_REGISTRY } from '@/lib/reviews/onchain';
import { browserRpcUrls } from '@/lib/wallet/browser-rpc';

import { askToSign } from './approvals';
import type { BatchCall } from './batch';
import { DEVICE_WALLET_CHAINS, DEVICE_WALLET_ID } from './chains';
import type { KnownContracts } from './describe';
import { DeviceWalletError } from './errors';
import { createDeviceProvider, type DeviceProvider } from './provider';
import { forgetRecord, readRecord } from './record';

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

export function knownContracts(chainId: number): KnownContracts {
  const { commerce, router, policy } = correctedErc8183Addresses(chainId);
  return { commerce, router, policy, registry: IDENTITY_REGISTRY[chainId], reviews: REPUTATION_REGISTRY[chainId], swap: PANCAKE_V3_SWAP_ROUTER };
}

/** A lone payment names a job and an amount but not the token, so the escrow is asked which one. */
async function jobToken(chainId: number, calls: readonly BatchCall[]): Promise<Address | null> {
  const { commerce } = knownContracts(chainId);
  if (calls.length !== 1 || calls[0].to.toLowerCase() !== commerce.toLowerCase()) return null;
  try {
    const { functionName, args } = decodeFunctionData({ abi: COMMERCE_TOKEN_ABI, data: calls[0].data });
    if (functionName !== 'fund' && functionName !== 'setBudget') return null;
    return await deviceClient(chainId).readContract({ address: commerce, abi: COMMERCE_TOKEN_ABI, functionName: 'jobPaymentToken', args: [args[0]] });
  } catch {
    return null;
  }
}

let provider: DeviceProvider | null = null;

export function deviceProvider(): DeviceProvider {
  provider ??= createDeviceProvider({ address: () => readRecord()?.address ?? null, ask: askToSign, client: deviceClient, chains: DEVICE_WALLET_CHAINS, jobToken });
  return provider;
}

/**
 * The device wallet as one more wallet to connect. Making or opening it is
 * the connect sheet's job (`ceremony.ts`); by the time this runs, the browser
 * knows its address, and connecting asks for nothing.
 */
export function deviceWallet() {
  return createConnector<DeviceProvider>((config) => ({
    id: DEVICE_WALLET_ID,
    name: 'Passkey wallet',
    type: DEVICE_WALLET_ID,
    async connect({ chainId } = {}) {
      const accounts = await this.getAccounts();
      if (!accounts.length) throw new DeviceWalletError('Open your passkey wallet first.');
      if (chainId && DEVICE_WALLET_CHAINS.includes(chainId)) await this.switchChain!({ chainId });
      return { accounts: accounts as never, chainId: await this.getChainId() };
    },
    async disconnect() {
      forgetRecord();
    },
    async getAccounts() {
      return ((await deviceProvider().request({ method: 'eth_accounts' })) as Address[]).map((address) => getAddress(address));
    },
    async getChainId() {
      return Number(await deviceProvider().request({ method: 'eth_chainId' }));
    },
    async getProvider() {
      return deviceProvider();
    },
    async isAuthorized() {
      return readRecord() !== null;
    },
    async switchChain({ chainId }) {
      await deviceProvider().request({ method: 'wallet_switchEthereumChain', params: [{ chainId: `0x${chainId.toString(16)}` }] });
      config.emitter.emit('change', { chainId });
      return config.chains.find((chain) => chain.id === chainId)!;
    },
    onAccountsChanged() {},
    onChainChanged() {},
    onDisconnect() {
      config.emitter.emit('disconnect');
    },
  }));
}
