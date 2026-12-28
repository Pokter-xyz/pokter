import { getAddress } from 'viem';
import { createConnector } from 'wagmi';

import { DEVICE_WALLET_CHAINS, DEVICE_WALLET_ID } from './chains';
import { DeviceWalletError } from './errors';
import type { DeviceProvider } from './provider';
import { forgetRecord, readRecord } from './record';

const provider = () => import('./network').then(({ deviceProvider }) => deviceProvider());

/**
 * The device wallet as one more wallet to connect. Making or opening it is
 * the connect sheet's job (`ceremony.ts`); by the time this runs, the browser
 * knows its address, and connecting asks for nothing. The list of wallets is
 * part of every page, so the wallet itself (`network.ts`) loads on first use.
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
      const record = readRecord();
      return record ? [getAddress(record.address)] : [];
    },
    async getChainId() {
      return Number(await (await provider()).request({ method: 'eth_chainId' }));
    },
    async getProvider() {
      return provider();
    },
    async isAuthorized() {
      return readRecord() !== null;
    },
    async switchChain({ chainId }) {
      await (await provider()).request({ method: 'wallet_switchEthereumChain', params: [{ chainId: `0x${chainId.toString(16)}` }] });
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
