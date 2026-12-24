import type { ReactNode } from 'react';

import { CATEGORY_BY_ID, type Classification } from '@/lib/agents/categories';
import { cn } from '@/lib/ui/cn';
import { AgentAvatar } from '@/ui/Agent';
import { NetworkRow } from '@/ui/Network';

/** One line of the receipt. `value` null: not known until there is a price. */
export interface ReceiptLine {
  label: string;
  value: string | null;
  note?: ReactNode;
  /** Figures line up in the readout face; words do not need it. */
  figure?: boolean;
}

/**
 * What is being bought and what it costs, as the receipt it will become.
 *
 * It fills in as the buyer goes: the agent and the network from the start,
 * the price once the agent has signed one, the total once the wallet is
 * known, and the job number when it is paid. It sits where the hire card sat
 * on the agent's page, at the same width, so pressing Hire turns one into the
 * other rather than opening somewhere new.
 */
export function Receipt({ agent, chainId, lines, total, paid, children }: {
  agent: { name: string; imageUrl: string | null; key: string; category: string };
  chainId: number;
  lines: ReceiptLine[];
  total: { value: string | null; note: string | null };
  paid: boolean;
  /** The button and the line under it. */
  children?: ReactNode;
}) {
  const category = CATEGORY_BY_ID.get(agent.category as Classification)?.label ?? null;
  return (
    <aside aria-label="Receipt" data-network={chainId} className="receipt-lift">
      <div className="receipt flex flex-col px-5 pb-9 pt-5 @[56rem]:px-[22px] @[56rem]:pb-7">
        <div className="flex items-center gap-3">
          <AgentAvatar name={agent.name} imageUrl={agent.imageUrl} seed={agent.key} size={46} />
          <div className="min-w-0">
            <p className="font-semibold leading-snug [overflow-wrap:anywhere]">{agent.name}</p>
            {category && <p className="text-[13px] text-ink-3">{category}</p>}
          </div>
        </div>
        <NetworkRow chainId={chainId} className="mt-4 pl-[11px]" />
        <Tear />
        <dl className="flex flex-col gap-2.5 text-[14px]">
          {lines.map((line) => (
            <div key={line.label} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
              <dt className="text-ink-2">{line.label}</dt>
              <dd className={cn('ml-auto text-right', line.value === null ? 'text-[13px] text-ink-3' : line.figure && 't-readout')}>{line.value ?? 'after your brief'}</dd>
              {line.note && <dd className="w-full text-[12.5px] leading-snug text-ink-3">{line.note}</dd>}
            </div>
          ))}
        </dl>
        <Tear />
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span className="font-semibold">{paid ? 'In escrow' : 'You pay'}</span>
          <strong className={cn('text-right', total.value === null ? 'text-[14px] font-normal text-ink-3' : cn('t-readout font-semibold tracking-[-0.03em]', total.value.length > 15 ? 'text-[17px]' : 'text-[24px] leading-tight'))}>
            {total.value ?? 'after your brief'}
          </strong>
          {total.note && <span className="w-full text-right text-[12.5px] text-ink-3">{total.note}</span>}
        </div>
        {children && <div className="mt-5 hidden flex-col gap-2.5 @[56rem]:flex">{children}</div>}
      </div>
      {paid && (
        <p className="receipt-stamp absolute -right-1.5 -top-6 rotate-6 rounded-[9px] border-[2.5px] border-ok bg-raised px-3 py-1.5 text-center text-[14px] font-bold leading-tight tracking-[0.09em] text-ok @[56rem]:-right-4">
          PAID<span className="block text-[10.5px] font-medium tracking-[0.05em]">held in escrow</span>
        </p>
      )}
    </aside>
  );
}

function Tear() {
  return <div aria-hidden className="my-5 border-t-[1.5px] @[56rem]:my-4 border-dashed border-rule-strong" />;
}
