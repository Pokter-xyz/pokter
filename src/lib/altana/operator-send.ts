import 'server-only';

import { createPublicClient, createWalletClient, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { adminSigner, altanaNetworkFor, type OperatorPurpose } from '@/lib/altana/client';
import { sendingTransport } from '@/lib/chain/transport';

import { inOperatorTurn } from './operator-turn';

/** How long one send may hold the turn while it confirms. BNB Chain takes a few seconds. */
const CONFIRM_TIMEOUT_MS = 60_000;

/**
 * Send an ordinary transaction from the operator wallet and wait for it to
 * confirm. Throws when it reverts, or when it has not confirmed in time; it
 * may still land then, so a caller must read the chain before sending again.
 */
export function sendAsOperator(purpose: OperatorPurpose, chainId: number, call: { to: Address; data?: Hex; value?: bigint }): Promise<Hex> {
  /* Refuses a purpose not permitted on this network, before the key is used. */
  adminSigner(purpose);
  const account = privateKeyToAccount(process.env.ALTANA_ADMIN_KEY as Hex);
  const { chain } = altanaNetworkFor(chainId);
  return inOperatorTurn(chainId, async () => {
    const transport = sendingTransport(chainId);
    const hash = await createWalletClient({ account, chain, transport }).sendTransaction(call);
    const receipt = await createPublicClient({ chain, transport }).waitForTransactionReceipt({ hash, timeout: CONFIRM_TIMEOUT_MS });
    if (receipt.status !== 'success') throw new Error(`The transaction ${hash} reverted.`);
    return hash;
  });
}
