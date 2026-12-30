import { formatEther, formatUnits, type Address } from 'viem';

import { chainLabel, nativeSymbolFor } from '@/lib/network/presentation';
import { shortAddress } from '@/lib/ui/format';

import type { SignRequest } from './approvals';
import { describeCalls, describeMessage, describeTypedData, type Described, type KnownContracts } from './describe';
import type { Spend } from './spending';

/* Everything the approval screen says, worked out apart from how it is drawn: the site and the signing page each draw it. */

export interface ApprovalView extends Described {
  rows: { label: string; value: string }[];
  /** Set when the wallet cannot pay the fee and what goes with it. */
  tooLow: { title: string; body: string } | null;
}

/** A fee is a ceiling, so it is rounded up: two figures say enough. */
function atMost(wei: bigint): string {
  const digits = wei.toString().length;
  const unit = 10n ** BigInt(Math.max(0, digits - 2));
  return formatEther(((wei + unit - 1n) / unit) * unit);
}

function describe(request: SignRequest, at: KnownContracts, wallet: Address | null): Described {
  if (request.kind === 'calls') return describeCalls(request.calls, request.chainId, at, request.jobToken, wallet);
  return request.kind === 'message' ? describeMessage(request.message) : describeTypedData(request.typed, request.chainId);
}

export function approvalView(request: SignRequest, at: KnownContracts, wallet: Address | null, limit: { of: Spend; left: Spend } | null = null): ApprovalView {
  const native = nativeSymbolFor(request.chainId);
  const costs = request.kind === 'calls' ? request.feeWei + request.calls.reduce((sum, call) => sum + call.value, 0n) : 0n;
  const amount = (raw: bigint) => formatUnits(raw, 18);
  return {
    ...describe(request, at, wallet),
    rows: [
      ...(wallet ? [{ label: 'From', value: shortAddress(wallet) }] : []),
      { label: 'Network', value: chainLabel(request.chainId) },
      { label: 'Network fee', value: request.kind === 'calls' ? `up to ${atMost(request.feeWei)} ${native}` : 'None' },
      ...(limit ? [{ label: 'Left to spend today', value: `$${amount(limit.left.dollars)} of $${amount(limit.of.dollars)}` }] : []),
    ],
    tooLow: request.kind === 'calls' && request.balanceWei < costs
      ? { title: `Not enough ${native}`, body: `This needs up to ${atMost(costs)} ${native} and the wallet holds ${request.balanceWei === 0n ? 'none' : formatEther(request.balanceWei)}.` }
      : null,
  };
}
