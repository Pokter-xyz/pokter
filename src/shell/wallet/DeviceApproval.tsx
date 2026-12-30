'use client';

import { useEffect, useMemo, useState } from 'react';

import { FAUCETS, nativeSymbolFor } from '@/lib/network/presentation';
import { approvalView } from '@/lib/wallet/device/approval-view';
import { approve, refuse, showRequestsOn, type Waiting } from '@/lib/wallet/device/approvals';
import { unlock } from '@/lib/wallet/device/ceremony';
import { knownContracts } from '@/lib/wallet/device/network';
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

function ApprovalSheet({ waiting }: { waiting: Waiting }) {
  const { id, request } = waiting;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const said = useMemo(() => approvalView(request, knownContracts(request.chainId), readRecord()?.address ?? null), [request]);
  const record = readRecord();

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
          <Button onClick={() => void press()} busy={busy} disabled={said.tooLow !== null || !record} className="flex-1">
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
          {said.rows.map(({ label, value }) => (
            <div key={label} className="flex items-baseline justify-between gap-4">
              <dt className="text-ink-3">{label}</dt>
              <dd className={label === 'From' ? 't-readout text-right' : 'text-right'}>{value}</dd>
            </div>
          ))}
        </dl>
        {said.tooLow && (
          <Notice
            tone="watch"
            title={said.tooLow.title}
            action={request.chainId === 97 && FAUCETS ? <a className="link text-sm" href={FAUCETS.native} target="_blank" rel="noreferrer noopener">Get test {nativeSymbolFor(97)}</a> : undefined}
          >
            {said.tooLow.body}
          </Notice>
        )}
        {error && <Notice tone="bad">{error}</Notice>}
      </div>
    </Sheet>
  );
}
