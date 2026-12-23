import { POST as quoteRoute } from '@/app/api/hire/quote/route';
import { apiJson, apiRateLimit } from '@/lib/api/respond';
import { quoteForCode } from '@/lib/api/hire';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** An agent's signed price for a task, for a program that will hire it (`lib/api/hire`). The task is sent to the agent. */
export async function POST(request: Request) {
  const limited = apiRateLimit(request, 'quotes', 20);
  if (limited) return limited;
  const { status, body } = await quoteForCode(request, quoteRoute);
  return apiJson(body, status, { perRequest: true });
}
