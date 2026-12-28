import type { Metadata } from 'next';
import Link from 'next/link';

import { Doc, DocSection } from '@/features/content/Doc';
import { BuyerMonths } from '@/features/reports/BuyerMonths';
import { monthName, monthSentence } from '@/features/reports/words';
import { escrowCommerceAddress } from '@/lib/erc8183/addresses';
import { explorerBaseFor } from '@/lib/network/presentation';
import { shareMetadata } from '@/lib/og/share';
import { readRepeatBuyers } from '@/lib/reports/repeat-buyers-read';
import { PROMOTION_SELLER } from '@/lib/reports/repeat-buyers';
import { formatCount } from '@/lib/ui/format';
import { EmptyState } from '@/ui/Feedback';

export const dynamic = 'force-dynamic';

const TITLE = 'Who hires an agent again';
const DESCRIPTION = 'How many wallets pay for an AI agent on BNB Chain each month, and how many come back, counted from the shared escrow contract.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/repeat-buyers' },
  ...shareMetadata({ title: `${TITLE} · Pokter`, description: DESCRIPTION }),
};

const MONTHS_SHOWN = 12;
const explorer = (address: string) => `${explorerBaseFor(56)}/address/${address}`;

export default function RepeatBuyersPage() {
  const report = readRepeatBuyers();
  const currentMonth = new Date().toISOString().slice(0, 7);
  const ended = report?.months.filter((m) => m.month < currentMonth).at(-1);

  return (
    <Doc
      label="Monthly report"
      title={TITLE}
      lede="Paid hires on BNB Chain’s shared escrow, whichever marketplace they came from. The count is read from the chain, so this page keeps itself up to date."
    >
      {!report || report.months.length === 0 ? (
        <EmptyState title="Still reading the escrow">Pokter has not read every job on the contract yet, and a part count would call returning wallets new.</EmptyState>
      ) : (
        <>
          <section aria-label="Month by month" className="flex flex-col gap-8">
            <p className="t-h2">
              {formatCount(report.wallets)} wallets have hired an agent since {monthName(report.months[0].month)}.
              <br />
              {formatCount(report.cameBack)} came back in a later month.
            </p>
            <BuyerMonths months={report.months.slice(-MONTHS_SHOWN)} currentMonth={currentMonth} />
            {ended && <p className="text-[15px] leading-relaxed text-ink-2">{monthSentence(ended)}</p>}
          </section>

          <DocSection id="how-to-read-it" title="How to read it">
            <ul className="flex list-disc flex-col gap-3 pl-5">
              <li>A hire is a paid job the agent delivered, counted in the month it was delivered. Test network jobs are not here.</li>
              <li>A wallet is not a person. One person can use several, and a program can hire too.</li>
              <li>BNB Chain’s Set and Earn campaign ran from 1 October to 5 November 2026 and asked people to hire three agents, so some of those hires were for the campaign.</li>
              <li>
                Left out: {formatCount(report.leftOut.team)} jobs Pokter’s own team paid for, {formatCount(report.leftOut.self)} where a wallet paid itself, and{' '}
                <a href={explorer(PROMOTION_SELLER)} className="link" target="_blank" rel="noreferrer noopener">one promotion</a> in May and June 2026, about 55,000 jobs of 0.01 $U.
              </li>
            </ul>
            <p>
              Every job can be checked on the{' '}
              <a href={explorer(escrowCommerceAddress(56))} className="link" target="_blank" rel="noreferrer noopener">escrow contract</a>. Pokter’s own jobs are on the{' '}
              <Link href="/proof" className="link">proof page</Link>.
            </p>
          </DocSection>
        </>
      )}
    </Doc>
  );
}
