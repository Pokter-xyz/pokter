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

test('@after-deadline the server clock moves when the run asks it to', async ({ page }) => {
  // The page reads the server's clock: after the deadline it renders its closed state.
  await page.goto('/set-and-earn');
  await expect(page.getByText('Set and Earn has closed')).toBeVisible();
});
