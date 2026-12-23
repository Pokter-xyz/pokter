import { POST as indexRoute } from '@/app/api/jobs/index/route';
import { POST as notifyRoute } from '@/app/api/notify-funded/route';
import { announceFromCode } from '@/lib/api/hire';
import { apiJson, apiRateLimit } from '@/lib/api/respond';
import { getJobStore } from '@/lib/erc8183/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Tell Pokter a job was funded from a program, so its agent starts (`lib/api/hire`). */
export async function POST(request: Request) {
  const limited = apiRateLimit(request, 'jobs-announce', 20);
  if (limited) return limited;
  const { status, body } = await announceFromCode(request, { index: indexRoute, notify: notifyRoute }, (chainId, jobId) => getJobStore().byId(`${chainId}:${jobId}`));
  return apiJson(body, status, { perRequest: true });
}
