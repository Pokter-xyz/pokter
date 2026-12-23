import type { Metadata } from 'next';
import Link from 'next/link';

import { Guide, GuideSection, GuideSteps, NextActions, Troubles } from '@/features/guides/Guide';
import { guide } from '@/lib/guides/catalogue';
import { alertFor, DANGER_LINE, levelOf, REPEAT_MS, STALE_AFTER_MS, THRESHOLDS, type Level } from '@/lib/loan-watch/rules';
import { shareMetadata } from '@/lib/og/share';

const entry = guide('loan-alerts');

const TITLE = 'Get alerts before your Venus loan is liquidated';

export const metadata: Metadata = {
  title: TITLE,
  description: entry.summary,
  alternates: { canonical: entry.href },
  ...shareMetadata({ title: `${TITLE} · Pokter`, description: entry.summary }),
};

const HOUR = 3_600_000;
const EXAMPLE_LEVEL = THRESHOLDS[1];

/*
 * A falling and recovering health factor, run through the rule the alerts
 * themselves use, so the example cannot promise an email nobody gets.
 */
const READINGS = [1.62, 1.41, 1.27, 1.08, 0.98, 1.44];
const SAID: Record<Level, string> = {
  'no-debt': 'No debt',
  safe: 'Safe',
  below: 'Below your level',
  danger: `Under ${DANGER_LINE}, close to liquidation`,
  liquidatable: 'Can be liquidated now',
};

function exampleRows() {
  let previous: Level | null = null;
  return READINGS.map((healthFactor) => {
    const next = levelOf(healthFactor, EXAMPLE_LEVEL, previous);
    const alert = alertFor({ previous, next, lastAlertAtMs: 0, nowMs: 0 });
    const recovered = next === 'safe' && previous !== null && previous !== 'safe';
    previous = next;
    return { healthFactor, said: recovered ? 'Safe again' : SAID[next], email: alert !== null };
  });
}

export default function LoanAlertsGuide() {
  return (
    <Guide
      entry={entry}
      title={TITLE}
      lede="A loan on Venus can be liquidated when its health factor falls below 1. Pokter reads your position about every ten minutes and emails you when it drops below the level you choose, so you have a chance to repay or add collateral first."
      facts={[
        { label: 'Who it’s for', value: 'Anyone borrowing on Venus Core Pool, on BNB Chain.' },
        { label: 'You need', value: 'The address of the wallet with the loan, and an email address. There is no wallet to connect and nothing to sign.' },
        {
          label: 'What it costs',
          value: 'Nothing. A full report with the exact amount to repay is a separate, paid job from Brinkwatch, Pokter’s own loan agent, and is always your choice.',
        },
        { label: 'Networks and money', value: 'BNB Chain only. Pokter reads the position from Venus and never touches it: it cannot repay, borrow or move anything for you.' },
      ]}
      sections={[
        { id: 'steps', label: 'Steps' },
        { id: 'example', label: 'When you hear from us' },
        { id: 'troubleshooting', label: 'If something goes wrong' },
        { id: 'next', label: 'Next' },
      ]}
    >
      <GuideSection id="steps" title="Set it up">
        <GuideSteps
          steps={[
            {
              title: 'Check the position',
              body: (
                <p>
                  Open <Link href="/watch" className="link">Venus liquidation alerts</Link>, paste the wallet address and press Check now. You see the health factor, the collateral and the debt, as Venus itself counts them.
                </p>
              ),
            },
            {
              title: 'Choose your level',
              body: (
                <p>
                  Pick {THRESHOLDS.map((level) => level.toFixed(1)).join(', ').replace(/, ([^,]*)$/, ' or $1')}, or type your own. A higher number warns you earlier. If your collateral moves a lot in price, choose a higher one.
                </p>
              ),
            },
            { title: 'Confirm your email', body: <p>Pokter sends you a link. Nothing is watched until you open it.</p> },
            { title: 'Act when an alert arrives', body: <p>Repay some of the loan or add collateral on Venus. Every email has a link that stops the alerts.</p> },
          ]}
        />
      </GuideSection>

      <GuideSection id="example" title="When you hear from us">
        <p>With the level set at {EXAMPLE_LEVEL.toFixed(1)}, these readings, one after another, would go like this:</p>
        <table className="w-full max-w-lg text-left text-[14.5px]">
          <thead className="text-[13px] text-ink-3">
            <tr>
              <th scope="col" className="py-1.5 pr-4 font-normal">Health factor</th>
              <th scope="col" className="py-1.5 pr-4 font-normal">What it means</th>
              <th scope="col" className="py-1.5 font-normal">Email</th>
            </tr>
          </thead>
          <tbody>
            {exampleRows().map((row) => (
              <tr key={row.healthFactor}>
                <td className="t-readout py-1.5 pr-4 text-ink">{row.healthFactor.toFixed(2)}</td>
                <td className="py-1.5 pr-4">{row.said}</td>
                <td className="py-1.5">{row.email ? <strong>Yes</strong> : 'No'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          While the loan stays under {DANGER_LINE}, you are reminded every {REPEAT_MS / HOUR} hours. When it recovers, you hear once.
        </p>
      </GuideSection>

      <GuideSection id="troubleshooting" title="If something goes wrong">
        <Troubles
          rows={[
            { what: 'No email came', fix: 'Look in spam for the confirmation link. Until you open it, nothing is watched.' },
            { what: 'The price fell very fast', fix: 'Positions are read about every ten minutes, so a sharp move can liquidate a loan between two readings. Use this as a second pair of eyes, not your only one.' },
            { what: 'Pokter cannot read the position', fix: `If reading fails for ${STALE_AFTER_MS / HOUR} hours, you get one email saying so, rather than silence.` },
            { what: 'The loan is in an isolated pool', fix: 'Only Venus Core Pool is covered.' },
          ]}
        />
      </GuideSection>

      <GuideSection id="next" title="Next">
        <NextActions
          actions={[
            { href: '/watch', label: 'Set up an alert', primary: true },
            { href: '/task-guides/health-factor', label: 'Get a full loan report' },
          ]}
        />
      </GuideSection>
    </Guide>
  );
}
