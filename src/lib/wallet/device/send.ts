import { numberToHex, type Address, type Hex } from 'viem';

import { transferCall, type SendPlan } from '@/lib/wallet/send';

import { deviceClient, deviceProvider } from './connector';
import { DeviceWalletError } from './errors';

/** Moves tokens out of the device wallet, through the same approval as everything else it signs. */
export async function sendFromDevice({ from, plan, chainId }: { from: Address; plan: SendPlan; chainId: number }): Promise<Hex> {
  const { to, value, data } = transferCall(plan, chainId);
  const hash = (await deviceProvider().request({ method: 'eth_sendTransaction', params: [{ from, to, data, value: numberToHex(value) }] })) as Hex;
  const receipt = await deviceClient(chainId).waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new DeviceWalletError('The transfer was refused on chain, so nothing was sent. Only its network fee was spent.');
  return hash;
}
