/**
 * Ask Brinkwatch and Centreline the example each publishes, on BNB Chain
 * mainnet, read-only. Both examples name a real wallet, and its owner can
 * repay the loan or withdraw the position at any time; the example then
 * answers that there is nothing to report. Exits non-zero when one does.
 *
 *   npx tsx --conditions=react-server scripts/house-example-wallets-check.mts
 *
 * To try a replacement before publishing it, name the agent and the wallet:
 *
 *   npx tsx --conditions=react-server scripts/house-example-wallets-check.mts centreline 0x…
 */
import { publicErrorMessage } from '../src/lib/api/public-error';
import { brinkwatch } from '../src/lib/house/agents/brinkwatch';
import { centreline } from '../src/lib/house/agents/centreline';

const WALLET = /0x[0-9a-fA-F]{40}/;
type Answer = { summary?: string; status?: string; positions?: { position: string; status: string }[]; as_of?: { block: string } };

const EXAMPLES = [
  { agent: brinkwatch, needs: 'a Venus loan', has: (answer: Answer) => answer.status !== undefined && answer.status !== 'no-debt' },
  { agent: centreline, needs: 'an open PancakeSwap v3 position', has: (answer: Answer) => (answer.positions ?? []).some((position) => position.status !== 'closed') },
];

const [slug, replacement] = process.argv.slice(2);
const chosen = slug ? EXAMPLES.filter(({ agent }) => agent.slug === slug) : EXAMPLES;
if (chosen.length === 0 || (slug && !WALLET.test(replacement ?? ''))) {
  console.error(`Name one of ${EXAMPLES.map(({ agent }) => agent.slug).join(', ')} and a wallet, or nothing to check what is published.`);
  process.exit(2);
}

const results = await Promise.all(
  chosen.map(async ({ agent, needs, has }) => {
    const published = agent.skill.examples[0];
    const brief = replacement ? published.replace(WALLET, replacement) : published;
    const wallet = brief.match(WALLET)?.[0] ?? 'no wallet named';
    const outcome = await agent.run(brief, { chainId: 56, now: new Date() }).catch((error: unknown) => ({ ok: false as const, error: publicErrorMessage(error) }));
    // A chain that could not be read says nothing about the wallet, but it is not a pass either.
    if (!outcome.ok) return { ok: false, line: `FAIL ${agent.slug} ${wallet}  not read: ${outcome.error}` };
    const answer = outcome.content as Answer;
    const ok = has(answer);
    return { ok, line: `${ok ? 'ok  ' : 'FAIL'} ${agent.slug} ${wallet}  block ${answer.as_of?.block}: ${answer.summary}${ok ? '' : ` The example needs ${needs}.`}` };
  }),
);
for (const { line } of results) console.log(line);
if (results.some(({ ok }) => !ok)) process.exit(1);
