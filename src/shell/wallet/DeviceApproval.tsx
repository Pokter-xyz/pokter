'use client';

import { useEffect, useMemo, useState } from 'react';
import { formatEther } from 'viem';

import { FAUCETS, chainLabel, nativeSymbolFor } from '@/lib/network/presentation';
import { shortAddress } from '@/lib/ui/format';
import { approve, refuse, showRequestsOn, type SignRequest, type Waiting } from '@/lib/wallet/device/approvals';
import { unlock } from '@/lib/wallet/device/ceremony';
import { knownContracts } from '@/lib/wallet/device/network';
import { describeCalls, describeMessage, describeTypedData, type Described } from '@/lib/wallet/device/describe';
import { readRecord } from '@/lib/wallet/device/record';
import { devicePasskeyError } from '@/lib/wallet/passkey-errors';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Feedback';
import { Icon } from '@/ui/icons';
import { Sheet } from '@/ui/Sheet';

/**
 * The passkey wallet's own screen. A wallet app shows what it is about to
 * sign; this wallet lives in the page, so the page shows it, and nothing is
 * signed until Approve is pressed and the passkey answers.
 */
export function DeviceApproval() {
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  useEffect(() => showRequestsOn(setWaiting), []);
  return waiting ? <ApprovalSheet key={waiting.id} waiting={waiting} /> : null;
}

function describe(request: SignRequest): Described {
  if (request.kind === 'calls') return describeCalls(request.calls, request.chainId, knownContracts(request.chainId), request.jobToken, readRecord()?.address);
  return request.kind === 'message' ? describeMessage(request.message) : describeTypedData(request.typed, request.chainId);
}

/** A fee is a ceiling, so it is rounded up: two figures say enough. */
function atMost(wei: bigint): string {
  const digits = wei.toString().length;
  const unit = 10n ** BigInt(Math.max(0, digits - 2));
  return formatEther(((wei + unit - 1n) / unit) * unit);
}

function ApprovalSheet({ waiting }: { waiting: Waiting }) {
  const { id, request } = waiting;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const said = useMemo(() => describe(request), [request]);
  const record = readRecord();
  const native = nativeSymbolFor(request.chainId);
  const costs = request.kind === 'calls' ? request.feeWei + request.calls.reduce((sum, call) => sum + call.value, 0n) : 0n;
  const short = request.kind === 'calls' && request.balanceWei < costs;

  async function press() {
    if (!record) return refuse(id);
    setBusy(true);
    setError(null);
    try {
      await approve(id, () => unlock(record));
    } catch (cause) {
      setError(devicePasskeyError(cause));
      setBusy(false);
    }
  }

  return (
    <Sheet
      open
      onClose={() => refuse(id)}
      title="Approve with your passkey"
      icon={<span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-sunken"><Icon.Key size={17} /></span>}
      footer={
        <div className="flex gap-2 pb-4">
          <Button intent="secondary" onClick={() => refuse(id)} className="flex-1">
            Cancel
          </Button>
          <Button onClick={() => void press()} busy={busy} disabled={short || !record} className="flex-1">
            Approve
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <p className="text-xl font-semibold leading-snug">{said.title}</p>
          {said.lines.map((line, index) => (
            <p key={index} className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-2">{line}</p>
          ))}
        </div>
        {!said.known && <Notice tone="watch" title="Check this one carefully">It is not something Pokter usually asks for. If you did not start it, press Cancel.</Notice>}
        <dl className="flex flex-col gap-2 text-sm">
          {record && <Row label="From" value={<span className="t-readout">{shortAddress(record.address)}</span>} />}
          <Row label="Network" value={chainLabel(request.chainId)} />
          <Row label="Network fee" value={request.kind === 'calls' ? `up to ${atMost(request.feeWei)} ${native}` : 'None'} />
        </dl>
        {short && (
          <Notice
            tone="watch"
            title={`Not enough ${native}`}
            action={request.chainId === 97 && FAUCETS ? <a className="link text-sm" href={FAUCETS.native} target="_blank" rel="noreferrer noopener">Get test {native}</a> : undefined}
          >
            This needs up to {atMost(costs)} {native} and the wallet holds {request.balanceWei === 0n ? 'none' : formatEther(request.balanceWei)}.
          </Notice>
        )}
        {error && <Notice tone="bad">{error}</Notice>}
      </div>
    </Sheet>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-ink-3">{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}
