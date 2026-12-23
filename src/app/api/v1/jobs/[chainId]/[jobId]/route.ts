import { GET as jobRoute } from '@/app/api/jobs/[jobId]/route';
import { jobForCode } from '@/lib/api/hire';
import { apiJson, apiOptions, apiRateLimit } from '@/lib/api/respond';

export const dynamic = 'force-dynamic';
export const maxDuration = 20;

export function OPTIONS() {
  return apiOptions();
}

/** Where a hired job stands, read from the escrow, and the address of its answer once delivered. */
export async function GET(request: Request, { params }: { params: Promise<{ chainId: string; jobId: string }> }) {
  const limited = apiRateLimit(request, 'job');
  if (limited) return limited;
  const { chainId, jobId } = await params;
  const { status, body } = await jobForCode(request, chainId, jobId, jobRoute);
  return apiJson(body, status, { perRequest: true });
}
