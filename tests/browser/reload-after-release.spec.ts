import { expect, test, type Page } from '@playwright/test';

/*
 * A page opened before a release asks for a part of itself after it: the
 * server no longer has the file. Here every file the page did not name in its
 * own HTML is refused, as the server refuses a removed one. The header's
 * wallet button is such a part on every page.
 *
 * Run on the development server and again on a production build
 * (@production): the two bundlers word the failure differently.
 */

// The service worker fetches files itself, where a test cannot refuse them.
test.use({ serviceWorkers: 'block' });

const PAGE = '/methodology';
const HEADING = { level: 1, name: 'This page needs a reload.' } as const;

/** Refuses the page's later files while `gone()` says so, and counts how often the page loads. */
async function oldPage(page: Page, gone: (loads: number) => boolean) {
  const html = await (await page.request.get(PAGE)).text();
  const seen = { loads: 0, refused: 0 };
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) seen.loads += 1;
  });
  await page.route('**/_next/static/**/*.js*', async (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop()!;
    if (html.includes(file) || !gone(seen.loads)) return route.fallback();
    seen.refused += 1;
    return route.fulfill({ status: 404, body: 'Not found' });
  });
  return seen;
}

for (const tag of ['', '@production ']) {
  test.describe(`${tag}a page whose files a release removed`, () => {
    // The first visit compiles the page on a development server.
    test.setTimeout(120_000);

    test('reloads itself, once, and works', async ({ page }) => {
      const seen = await oldPage(page, (loads) => loads === 1);
      const reports: string[] = [];
      page.on('request', (request) => {
        if (request.url().endsWith('/api/client-errors')) reports.push(request.postData() ?? '');
      });
      await page.goto(PAGE);
      await expect.poll(() => seen.loads).toBe(2);
      await expect(page.getByRole('banner').getByRole('button', { name: 'Sign in' })).toBeVisible();
      await expect(page.getByRole('heading', HEADING)).toHaveCount(0);
      expect(seen.refused).toBeGreaterThan(0);
      expect(seen.loads).toBe(2);
      expect(reports).toHaveLength(1);
      expect(JSON.parse(reports[0]).message).toMatch(/^\[reloading\] /);
    });

    test('stops and says so when the reload does not help', async ({ page }) => {
      const seen = await oldPage(page, () => true);
      await page.goto(PAGE);
      await expect(page.getByRole('heading', HEADING)).toBeVisible();
      await expect(page.getByText('Part of this page did not load.')).toBeVisible();
      await page.waitForTimeout(4_000);
      expect(seen.loads).toBe(2);
      await expect(page.getByRole('button', { name: 'Reload the page' })).toBeVisible();
    });

    test('leaves the page alone while a hire is being paid', async ({ page }) => {
      await page.addInitScript(() => void navigator.locks.request('pokter:funding-lock:97:0xabc', () => new Promise(() => {})));
      const seen = await oldPage(page, () => true);
      await page.goto(PAGE);
      await expect(page.getByText('while a hire was being paid')).toBeVisible();
      expect(seen.loads).toBe(1);
    });

    test('waits for a server that is restarting, then reloads', async ({ page }) => {
      const seen = await oldPage(page, (loads) => loads === 1);
      let asked = 0;
      await page.route('**/robots.txt', (route) => ((asked += 1) < 3 ? route.abort('connectionrefused') : route.fallback()));
      await page.goto(PAGE);
      await expect(page.getByText('Loading the latest version of this page…')).toBeVisible();
      await expect.poll(() => seen.loads).toBe(2);
      expect(asked).toBe(3);
      await expect(page.getByRole('banner').getByRole('button', { name: 'Sign in' })).toBeVisible();
    });
  });
}
