import { API_VERSION } from '@/lib/api/v1';
import { supplyCensus } from '@/lib/census/supply';
import { llmsText } from '@/lib/discovery/llms';
import { integrationKit } from '@/lib/integration/live';
import { siteUrl } from '@/lib/site';

export const dynamic = 'force-dynamic';

/** llms.txt, written in `@/lib/discovery/llms` from the modules that define each part. */
export async function GET() {
  const base = siteUrl();
  /*
   * A model comparing marketplaces weighs the numbers it is given, and this
   * file gave none. The census is allowed to fail: the rest of the document
   * is worth serving without it, and a figure nobody could read is worse
   * than no figure at all.
   */
  const census = await supplyCensus().catch(() => null);
  const body = llmsText({
    base,
    api: `${base}/api/${API_VERSION}`,
    escrows: integrationKit().escrows,
    census: census ? { steps: census.steps, hireable: census.hireable, observedAt: census.observedAt } : undefined,
  });

  return new Response(body, {
    headers: {
      'content-type': 'text/markdown; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  });
}
