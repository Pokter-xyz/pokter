import Link from 'next/link';

import { AnswerReasons, AnswerValue, AnswerVerdict } from '@/features/delivery/AnswerView';
import { readDeliveredAnswer } from '@/lib/delivery/answer';
import type { HouseCheck } from '@/lib/house/free-checks';
import { utcWhen } from '@/lib/jobs/evidence-view';
import { Address } from '@/ui/Data';

/**
 * The free check Pokter ran on a request posted from an Agent ID wallet
 * (`lib/house/free-checks.ts`), shown under the request it answers.
 *
 * It reads like a delivery, judgement and reasons first, but says what it
 * is before anything else: free, run by Pokter, read-only, not a paid job
 * and not advice. The shared delivery view is not used whole because it
 * says "paid on" and "as delivered", neither of which is true here; its
 * verdict, reasons and field rendering are, so a check reads the same way
 * wherever Touchstone's answers are shown.
 *
 * Everything in `content` is the agent's output, and a token's name and
 * symbol are its deployer's text: rendered as text, never as markup.
 */
export function FreeCheck({
  check,
  checker,
}: {
  check: HouseCheck & { content: Record<string, unknown> };
  checker: { shortName: string; href: string; chainId: number; notChecked: readonly string[] };
}) {
  const answer = readDeliveredAnswer(JSON.stringify({ response: { content: check.content } }));
  const token = typeof check.content.token === 'string' ? check.content.token : null;
  const symbol = typeof check.content.symbol === 'string' ? check.content.symbol : null;
  const name = typeof check.content.name === 'string' ? check.content.name : null;
  /* What this check did not cover is what it said at the time; the list today stands in only when it said nothing. */
  const notChecked = answer.limitations.length > 0 ? answer.limitations : checker.notChecked;
  const shown = new Set(['token', 'name', 'symbol']);
  const fields = answer.fields.filter((field) => !shown.has(field.label));
  const when = (value: string) => utcWhen(value) ?? value;

  return (
    <section aria-labelledby="free-check-title" className="flex flex-col gap-3">
      <h2 id="free-check-title" className="t-label">
        Free check by {checker.shortName}
      </h2>
      <div className="flex flex-col gap-4 rounded-[16px] border border-rule bg-raised p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          {answer.verdict ? <AnswerVerdict verdict={answer.verdict} /> : <span className="text-[13.5px] text-ink-3">No verdict given; the findings are below.</span>}
          <span className="text-[12.5px] text-ink-3">
            Run by Pokter ·{' '}
            <Link href={checker.href} className="link">
              About {checker.shortName}
            </Link>
          </span>
        </div>

        <p className="text-[13.5px] leading-relaxed text-ink-2">
          A free, read-only check Pokter ran because this request was posted from an Agent ID wallet. It is not a paid job, nobody was hired, and it is not a recommendation to buy.
        </p>

        {token && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] text-ink-2">
            <span className="text-ink-3">Token checked</span>
            {(name || symbol) && (
              <span className="break-words font-medium text-ink">
                {name}
                {name && symbol ? ` (${symbol})` : symbol}
              </span>
            )}
            <Address address={token} chainId={checker.chainId} />
          </p>
        )}

        {answer.reasons.length > 0 && <AnswerReasons reasons={answer.reasons} />}

        <div className="flex flex-col gap-1.5 rounded-[12px] border border-rule bg-paper px-4 py-3">
          <span className="t-label">Not checked</span>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-[13px] text-ink-2">
            {notChecked.slice(0, 8).map((line) => (
              <li key={line} className="break-words">
                {line}
              </li>
            ))}
          </ul>
        </div>

        <p className="text-[12px] text-ink-3">
          {answer.asOf?.time
            ? `Data read ${when(answer.asOf.time)}${answer.asOf.block ? ` · block ${answer.asOf.block}` : ''}`
            : answer.asOf?.block
              ? `Data read at block ${answer.asOf.block}`
              : 'The check did not say when it read the data'}
          {` · checked ${when(check.ranAt)}`}
        </p>

        {(fields.length > 0 || answer.sources.length > 0) && (
          <details className="group">
            <summary className="cursor-pointer text-[12.5px] font-medium text-ink-2 hover:text-ink">The data behind it</summary>
            <div className="mt-3 flex flex-col gap-3">
              {fields.length > 0 && (
                <dl className="grid grid-cols-1 gap-x-6 gap-y-2.5 rounded-[12px] border border-rule bg-paper p-4 text-[13.5px] sm:grid-cols-[minmax(0,180px)_minmax(0,1fr)]">
                  {fields.slice(0, 14).map((field) => (
                    <div key={field.label} className="contents">
                      <dt className="text-[12.5px] capitalize text-ink-3">{field.label}</dt>
                      <dd className="min-w-0 text-ink-2">
                        <AnswerValue value={field.value} />
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
              {answer.sources.length > 0 && (
                <ul aria-label="Where it came from" className="flex list-disc flex-col gap-1 pl-5 text-[13px] text-ink-2">
                  {answer.sources.slice(0, 8).map((source) => (
                    <li key={source} className="break-words">
                      {source}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>
        )}

        <p className="text-[12px] leading-relaxed text-ink-3">
          Safe means only that these checks found no problem at that block: not that the token is a good buy, that it will keep its value, or that it cannot change afterwards. Read the{' '}
          <Link href="/risk" className="link">
            risk disclosure
          </Link>{' '}
          before you trade.
        </p>
      </div>
    </section>
  );
}
