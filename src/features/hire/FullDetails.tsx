import type { ReactNode } from 'react';

import type { PayOption } from '@/lib/hire/pay-with';
import type { Hire } from '@/lib/hire/useHire';
import type { ServiceModeReading } from '@/lib/hire/service-mode';
import { POKTER_TERMS } from '@/lib/erc8183/terms';
import { tokenIdentity, type PaymentToken } from '@/lib/network/tokens';
import { shortAddress } from '@/lib/ui/format';
import { Details } from '@/ui/Data';
import { contractNote } from './RequestReview';

/**
 * Everything a careful buyer checks, one press away: which contracts, which
 * token exactly, what the agent signed, and what this payment can and cannot
 * do. The page above says what matters to everyone; this is the whole of it,
 * in full, before anything is paid.
 */
export function FullDetails({ hire, agent, escrow, networkLabel, payable, swap, service, deadline, networkFee, walletSteps, children }: {
  hire: Hire;
  agent: { name: string; tokenId: string };
  escrow: { commerce: string };
  networkLabel: string;
  payable: PaymentToken;
  swap: PayOption | null;
  service: ServiceModeReading;
  deadline: { deadline: string; reclaim: string };
  networkFee: string;
  /** What the wallet will ask for, in order. */
  walletSteps: string | null;
  /** What Pokter can check about the delivery. */
  children?: ReactNode;
}) {
  const priced = Boolean(hire.reviewQuote ?? hire.reviewCheck);
  const rows: Array<[string, ReactNode]> = [
    ['Agent', <>{agent.name}, #{agent.tokenId}, paid at <span className="t-readout">{shortAddress(hire.providerAddress)}</span></>],
    ['Token', <>{tokenIdentity(payable)}{payable.disclosure ? `. ${payable.disclosure}` : ''}</>],
    ...(swap && swap.source !== 'native' ? [['Swapped from', <>{swap.name}, contract <span className="t-readout">{swap.source}</span></>] as [string, ReactNode]] : []),
    ['Held by', <>ERC-8183 escrow on {networkLabel}, contract <span className="t-readout">{escrow.commerce}</span></>],
    ...(priced ? [['Service', `${service.label}. ${service.basis}`] as [string, ReactNode]] : []),
    ['You receive', service.deliverable],
    ['Its terms', `“${POKTER_TERMS.quality_standards}”`],
    ...(hire.compiled?.ok ? [['Your brief', contractNote(hire.compiled, agent.name)] as [string, ReactNode]] : []),
    ...(hire.reviewCheck?.state === 'accepted' && hire.reviewCheck.by === 'agent-answered'
      ? [['Agent accepted', `${agent.name} was asked about this exact brief and signed for it. Your budget is what you pay; the price it signed is not charged separately.`] as [string, ReactNode]]
      : []),
    ['Deadline', deadline.deadline],
    ['No delivery', deadline.reclaim],
    ['A bad delivery', 'Dispute it on the job page before the review window closes. The escrow does not judge quality itself: the escrow policy’s voters decide a dispute, not Pokter.'],
    ['Network fee', networkFee],
    ...(walletSteps ? [['Your wallet asks', walletSteps] as [string, ReactNode]] : []),
    ...(hire.authority
      ? [['Paying can’t', <ul key="cannot" className="flex list-disc flex-col gap-1 pl-4">{hire.authority.prohibited.map((p) => <li key={p}>{p}</li>)}</ul>] as [string, ReactNode]]
      : []),
  ];
  return (
    <Details summary="Full details">
      <dl className="grid gap-x-5 gap-y-1 text-[13.5px] leading-relaxed @[34rem]:grid-cols-[8.5rem_minmax(0,1fr)] @[34rem]:gap-y-2.5">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-ink-3">{label}</dt>
            <dd className="mb-2 min-w-0 text-ink-2 [overflow-wrap:anywhere] @[34rem]:mb-0">{value}</dd>
          </div>
        ))}
      </dl>
      {children && (
        <Details summary="What Pokter can check about the answer" className="mt-4">
          {children}
        </Details>
      )}
    </Details>
  );
}
