import { expect, test, type APIRequestContext, type APIResponse } from '@playwright/test';

import { MCP_TOOL_SUMMARIES } from '../../src/lib/mcp/catalogue';

/*
 * The harness itself: the test server answers, a public page renders with
 * its content, and the browser reports no error while it does.
 */
test('the methodology page renders without a browser error', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/methodology');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the MCP tools the pages describe are exactly the ones the server offers', async ({ request }) => {
  // The /mcp page, the developer reference, llms.txt and the share card read one list; the server keeps its own.
  const response = await request.post('/api/mcp', { data: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
  expect(response.ok()).toBe(true);
  const { result } = (await response.json()) as { result: { tools: Array<{ name: string }> } };
  expect(MCP_TOOL_SUMMARIES.map(([name]) => name).sort()).toEqual(result.tools.map((tool) => tool.name).sort());
});

async function sharePicture(request: APIRequestContext, path: string): Promise<APIResponse> {
  const html = await (await request.get(path)).text();
  const address = /property="og:image" content="([^"]+)"/.exec(html)?.[1].replaceAll('&amp;', '&');
  expect(address, `${path} names its share picture`).toBeTruthy();
  const url = new URL(address!);
  const picture = await request.get(url.pathname + url.search);
  expect(picture.status(), path).toBe(200);
  expect(picture.headers()['content-type'], path).toContain('image/png');
  return picture;
}

test('a share picture with live figures is drawn when it is asked for', async ({ request }) => {
  await sharePicture(request, '/methodology');
});

test('@production a share picture with live figures is not stored by the build', async ({ request }) => {
  // The build has no figures, and Next marks whatever it answers from there.
  expect((await sharePicture(request, '/requests')).headers()['x-nextjs-cache']).toBe('HIT');
  for (const path of ['/methodology', '/discover', '/leaderboard']) {
    expect((await sharePicture(request, path)).headers()['x-nextjs-cache'], path).toBeUndefined();
  }
});

test('a misspelled Discover link that was shared goes to Discover, with its filters', async ({ request }) => {
  const answer = await request.get('/dicover?category=token-safety', { maxRedirects: 0 });
  expect(answer.status()).toBe(307);
  expect(answer.headers().location).toMatch(/\/discover\?category=token-safety$/);
});

test('@after-deadline the server clock moves when the run asks it to', async ({ page }) => {
  // The page reads the server's clock: after the deadline it renders its closed state.
  await page.goto('/set-and-earn');
  await expect(page.getByText('Set and Earn has closed')).toBeVisible();
});
