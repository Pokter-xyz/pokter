import { API_VERSION } from '@/lib/api/v1';
import { llmsText } from '@/lib/discovery/llms';
import { integrationKit } from '@/lib/integration/live';
import { siteUrl } from '@/lib/site';

export const dynamic = 'force-dynamic';

/** llms.txt, written in `@/lib/discovery/llms` from the modules that define each part. */
export async function GET() {
  const base = siteUrl();
  const body = llmsText({ base, api: `${base}/api/${API_VERSION}`, escrows: integrationKit().escrows });

  return new Response(body, {
    headers: {
      'content-type': 'text/markdown; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  });
}
