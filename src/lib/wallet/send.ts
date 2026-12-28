'use client';

import { encodeFunctionData, erc20Abi, type Address, type Hex } from 'viem';

import { landedHash } from '@/lib/altana/failures';
import { paymentTokenAt } from '@/lib/network/tokens';
import { walletClient } from '@/lib/wallet/passkey';
import type { SendableToken } from '@/lib/wallet/send-rules';

export interface SendPlan {
  token: SendableToken;
  /** For a token send: which token. Must be one Pokter offers on the chain; native ignores it. */
  tokenAddress?: Address;
  to: Address;
  /** Raw units of the token being sent. */
  amount: bigint;
}

/** The one call a transfer is: value with no data for the network's coin, or an ERC-20 transfer. */
export function transferCall(plan: SendPlan, chainId: number): { to: Address; value: bigint; data: Hex } {
  if (plan.token === 'native' || !plan.tokenAddress) {
    if (plan.token !== 'native') throw new Error(UNKNOWN_TOKEN);
    return { to: plan.to, value: plan.amount, data: '0x' };
  }
  /*
   * Any token Pokter knows on this network, not only $U: a passkey works
   * only on pokter.xyz, so money paid into it in USDT, USDC or USD1 can
   * leave only through here. Known, not "offered for hiring": a token
   * switched off for hires must still be withdrawable. An address outside
   * the list is refused, not sent: this moves money, and only what it can
   * name.
   */
  const token = paymentTokenAt(chainId, plan.tokenAddress);
  if (!token) throw new Error(UNKNOWN_TOKEN);
  return { to: token.address as Address, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [plan.to, plan.amount] }) };
}

const UNKNOWN_TOKEN = 'That token is not one Pokter knows on this network. Nothing was sent.';

/**
 * Move tokens out of a passkey wallet.
 *
 * One call either way: a native send is value with no data, and a token
 * send is an ERC-20 transfer. Both go through the same execute path the
 * hire and publish flows use, so there is one place where this wallet
 * signs anything.
 */
export async function sendFromPasskey(input: {
  wallet: { address: Address };
  signer: unknown;
  plan: SendPlan;
  /** The network the balance is on. The wallet must act there (`passkeyActsOn`); the page offers only those. */
  chainId: number;
}): Promise<Hex> {
  const { to, value, data } = transferCall(input.plan, input.chainId);
  const outcome = await walletClient().execute({
    wallet: { address: input.wallet.address },
    signer: input.signer as never,
    calls: [data === '0x' ? { to, value } : { to, data }],
    chainId: input.chainId,
  });
  return landedHash(outcome, 'The transfer', 'The wallet reported no transaction hash. Check the wallet before sending again.');
}
