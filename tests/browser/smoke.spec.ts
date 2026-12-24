import { expect, test } from '@playwright/test';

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

test('a share picture with live figures is drawn when it is asked for, not during the build', async ({ page, request }) => {
  for (const path of ['/discover', '/leaderboard', '/methodology']) {
    await page.goto(path);
    const address = await page.locator('meta[property="og:image"]').first().getAttribute('content');
    const url = new URL(address!);
    const picture = await request.get(url.pathname + url.search);
    expect(picture.status(), path).toBe(200);
    expect(picture.headers()['content-type'], path).toContain('image/png');
    // A production server marks anything it answers from the build.
    expect(picture.headers()['x-nextjs-cache'], path).toBeUndefined();
  }
});

test('a misspelled Discover link that was shared reaches Discover, with its filters', async ({ page }) => {
  await page.goto('/dicover?category=token-safety');
  await expect(page).toHaveURL(/\/discover\?category=token-safety$/);
});

test('@after-deadline the server clock moves when the run asks it to', async ({ page }) => {
  // The page reads the server's clock: after the deadline it renders its closed state.
  await page.goto('/set-and-earn');
  await expect(page.getByText('Set and Earn has closed')).toBeVisible();
});
