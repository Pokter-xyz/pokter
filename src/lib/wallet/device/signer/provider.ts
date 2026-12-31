import type { DeviceProvider } from '../provider';
import type { DeviceWalletRecord } from '../record';
import { SIGNING_METHODS, type Ask } from './protocol';

/**
 * The device wallet with its signing done on the signing page, for a wallet
 * that was made there. Reads, networks and the rest are answered here.
 */
export function withSigner(here: DeviceProvider, record: () => DeviceWalletRecord | null, ask: (ask: Ask) => Promise<unknown>): DeviceProvider {
  return {
    ...here,
    async request({ method, params }) {
      const kept = record();
      if (!kept || kept.credentialId !== null || !SIGNING_METHODS.has(method)) return here.request({ method, params });
      const chainId = Number(await here.request({ method: 'eth_chainId' }));
      return ask({ kind: 'sign', wallet: kept.address, chainId, method, params: Array.isArray(params) ? params : [] });
    },
  };
}
