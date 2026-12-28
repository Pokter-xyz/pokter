import type { BuyerMonth } from '@/lib/reports/repeat-buyers';

const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export function monthName(month: string, style: 'long' | 'short' = 'long'): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-US', { month: style, year: 'numeric', timeZone: 'UTC' });
}

/** One ended month in a sentence or two. */
export function monthSentence({ month, returning, first, returningSellers }: BuyerMonth): string {
  const wallets = returning + first;
  if (wallets === 0) return `In ${monthName(month)}, no wallet hired an agent.`;
  const hired = `In ${monthName(month)}, ${count(wallets, 'wallet', 'wallets')} hired an agent, and `;
  if (returning === 0) return `${hired}none of them had hired in an earlier month.`;
  const back = `${hired}${returning.toLocaleString('en-US')} had hired in an earlier month too.`;
  return returningSellers === 0 ? back : `${back} Of those ${returning.toLocaleString('en-US')}, ${count(returningSellers, 'is', 'are')} also paid as an agent.`;
}
