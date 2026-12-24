import { expect, test, type Page } from '@playwright/test';

import { BUYER } from './support/funding-gate';
import { TEST_AGENT } from './support/test-agent.mjs';

/*
 * The row of steps at the top of a hire. It sizes itself by the room it has,
 * so it is measured at each width it changes at: the smallest phones, where
 * the current step's name ran into the next one, up to a desktop.
 */
const WIDTHS = [320, 360, 375, 430, 640, 768, 1280];

/** What is wrong with the row at the page's width: parts that overlap, or that run past its end. */
const faults = (page: Page) =>
  page.getByRole('list', { name: 'Steps' }).evaluate((row) => {
    const parts = [...row.querySelectorAll('li > span')]
      .map((part) => ({ text: (part as HTMLElement).innerText || 'line', box: part.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0);
    const found = parts.slice(1).filter(({ box }, i) => box.left < parts[i].box.right - 0.5).map(({ text }) => `"${text}" overlaps what is before it`);
    const last = parts[parts.length - 1];
    if (last.box.right > row.getBoundingClientRect().right + 0.5) found.push(`"${last.text}" runs past the end`);
    return found;
  });

test.describe('the steps of a hire', () => {
  // The first visit compiles the hire page and its routes on a development server.
  test.setTimeout(180_000);

  test('fit in one row at every width, on the steps with the longest names', async ({ page }) => {
    await page.route((url) => url.hostname !== 'localhost' && url.hostname !== '127.0.0.1', (route) => route.abort('blockedbyclient'));
    await page.goto(`/hire/${TEST_AGENT.chainId}/${TEST_AGENT.tokenId}`);
    const measure = async (step: string) => {
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        expect(await faults(page), `${step} at ${width}px`).toEqual([]);
      }
    };
    const row = page.getByRole('list', { name: 'Steps' });

    await expect(page.getByRole('heading', { name: `Hire ${TEST_AGENT.name}` })).toBeVisible();
    await measure('Describe the job');
    // Every step is named where there is room, and only the current one where there is not.
    await expect(row.getByText('Fund', { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 375, height: 900 });
    await expect(row.getByText('Describe the job', { exact: true })).toBeVisible();
    await expect(row.getByText('Fund', { exact: true })).toBeHidden();

    await page.getByRole('textbox', { name: 'Your brief' }).fill(`Venus health factor for ${BUYER} and the repay that restores 1.5`);
    await page.getByRole('button', { name: 'Check the request' }).click();
    await expect(page.getByRole('heading', { name: 'Check the request' })).toBeVisible();
    await measure('Check the request');
  });
});
