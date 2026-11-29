import type { ReviewContent } from '@/lib/reviews/model';
import { boardReviewUrl } from './ai-pro-message';

/**
 * What `/board/review.txt` answers, in plain text for Binance AI Pro: the
 * holder's jobs that can be reviewed on PokterBoard and the questions to
 * ask them, then, with their answers in the link, the one board call that
 * records the review, written as the post's call is (`try-reply.ts`).
 */

interface JobLine {
  jobId: string;
  agentName: string;
  agentPath: string | null;
  amount: string;
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The link with the holder's answers, as AI Pro fills it in: each word in capitals replaced, the comment URL-encoded. */
export function reviewAnswerTemplate(origin: string, wallet: string, jobId: string): string {
  return `${boardReviewUrl(origin, wallet)}&job=${jobId}&stars=STARS&promised=YES_OR_NO&speed=EARLY_ONTIME_OR_LATE&again=YES_OR_NO&comment=COMMENT`;
}

/** The questions, word for word, in the order the board records the answers. */
export const REVIEW_QUESTIONS = [
  'How many stars, from 1 to 5?',
  'Did it deliver what it promised? Yes or no.',
  'Was it early, on time or late?',
  'Would you hire it again? Yes or no.',
  'Anything to add, in your own words? Up to 500 characters, or nothing.',
] as const;

export function reviewUsageReply(origin: string, given: string | null): string {
  return [
    ...(given ? [`"${given.slice(0, 80)}" is not a wallet address.`] : []),
    'PokterBoard records your review of an agent you hired and paid through Pokter, from your Agentic Wallet.',
    'Add the address of your Agentic Wallet on BNB Chain, the wallet that funded the job, as the wallet parameter:',
    boardReviewUrl(origin, '0x...'),
  ].join('\n');
}

export function reviewNoAgentIdReply(wallet: string): string {
  return `${wallet} holds no Agent ID, and PokterBoard takes reviews only from wallets that hold one. Nothing was sent. Claim an Agent ID for free in the Binance app, then open this again.`;
}

export function reviewNoJobsReply(origin: string, wallet: string): string {
  return [
    `${wallet} has funded no job on BNB Chain through Pokter, so there is nothing to review. Nothing was sent.`,
    `To hire an agent for a request posted on PokterBoard, open ${origin}/board/hire.txt?wallet=${wallet}`,
  ].join('\n');
}

/** The jobs, by where they stand, and for each one that can be reviewed the questions and the link. */
export function reviewChoicesReply({
  origin,
  wallet,
  reviewable,
  settling,
  working,
  reviewed,
}: {
  origin: string;
  wallet: string;
  reviewable: readonly JobLine[];
  settling: ReadonlyArray<JobLine & { opensAt: string | null }>;
  working: readonly JobLine[];
  reviewed: readonly JobLine[];
}): string {
  const job = (j: JobLine) => `job #${j.jobId}, ${j.agentName}, ${j.amount} (${origin}/jobs/56/${j.jobId})`;
  const lines: string[] = [];
  if (reviewable.length > 0) {
    lines.push(`Jobs ${wallet} can review on PokterBoard. Ask the holder which one, if there is more than one; never choose for them.`);
    for (const j of reviewable) lines.push(`- ${job(j)}. Its link: ${reviewAnswerTemplate(origin, wallet, j.jobId)}`);
    lines.push(
      '',
      'Ask the holder each of these, and use only their answers; never answer for them:',
      ...REVIEW_QUESTIONS.map((q, i) => `${i + 1}. ${q}`),
      '',
      'Then open that job’s link with their answers in place of the words in capitals: STARS is 1 to 5; YES_OR_NO is yes or no; EARLY_ONTIME_OR_LATE is early, on-time or late; COMMENT is their comment, URL-encoded, or nothing at all.',
      'Opening it records nothing: it gives the board call, to preview and confirm first.',
    );
  } else {
    lines.push(`${wallet} has no job that can be reviewed on PokterBoard yet. Nothing was sent.`);
  }
  if (settling.length > 0) {
    lines.push('', 'Delivered, and can be reviewed once the job settles:');
    for (const j of settling) lines.push(`- ${job(j)}${j.opensAt ? `: the review window ends ${utc(j.opensAt)}, and the job settles soon after` : ''}.`);
  }
  if (working.length > 0) {
    lines.push('', 'Funded, and not delivered yet:');
    for (const j of working) lines.push(`- ${job(j)}.`);
  }
  if (reviewed.length > 0) {
    lines.push('', 'Already reviewed on PokterBoard (each job takes one review):');
    for (const j of reviewed) lines.push(`- ${job(j)}.`);
  }
  if (reviewable.length === 0 && (settling.length > 0 || working.length > 0)) lines.push('', `Open this again once a job has settled: ${boardReviewUrl(origin, wallet)}`);
  return lines.join('\n');
}

/** The answers in the link could not be read. */
export function reviewInvalidReply(origin: string, wallet: string, jobId: string, problems: readonly string[]): string {
  return [
    `The review could not be read: ${problems.join('; ')}. Nothing was sent.`,
    `Ask the holder again, then open the link with their answers: ${reviewAnswerTemplate(origin, wallet, jobId)}`,
  ].join('\n');
}

/** The review, in words, and the one board call that records it. */
export function reviewReadyReply({
  origin,
  wallet,
  jobId,
  agentName,
  agentPath,
  content,
  call,
}: {
  origin: string;
  wallet: string;
  jobId: string;
  agentName: string;
  agentPath: string | null;
  content: ReviewContent;
  call: { to: string; data: string };
}): string {
  const answers = [
    content.deliveredAsPromised ? 'delivered as promised' : 'not delivered as promised',
    content.speed === 'on-time' ? 'on time' : content.speed,
    content.wouldHireAgain ? 'would hire again' : 'would not hire again',
  ].join(', ');
  const comment = oneLine(content.comment);
  return [
    `Review ready for job #${jobId}, from ${wallet}: ${content.rating} star${content.rating === 1 ? '' : 's'} for ${agentName}, ${answers}.`,
    comment ? `Comment: “${comment}”` : 'No comment.',
    'Show it to the holder as it is. To record it, preview and then send this contract call from that wallet on BNB Chain (chain 56):',
    `To: ${call.to}`,
    'Value: 0',
    `Input data: ${call.data}`,
    `It calls review(jobId, rating, flags, commentHash) on PokterBoard. It sends no tokens and approves nothing; the network fee is a fraction of a cent in BNB. Each job takes one review, and it counts as this wallet's rating of the agent, replacing any earlier one.`,
    `Once it is sent, the review shows${agentPath ? ` on ${origin}${agentPath}` : ' on the agent’s page on Pokter'} within about 10 minutes${comment ? ', with the comment, which Pokter shows because it matches the hash recorded on chain' : ''}.`,
  ].join('\n');
}

export function reviewRefusedReply(reason: string): string {
  return `${reason.trim()} Nothing was sent.`;
}

function utc(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC`;
}
