import 'server-only';

/**
 * Draw the picker's link preview once the server has settled.
 *
 * Its first drawing reads every tracked agent's year, which takes long
 * enough that a link crawler asking first would give up and remember no
 * image. So the server asks first. It waits a few minutes because the
 * read holds the CPU, and a fresh release is being checked page by page
 * in the meantime.
 */
const AFTER_MS = 3 * 60_000;

export function warmWrappedSoon(): void {
  const timer = setTimeout(() => {
    void (async () => {
      const [{ longestRecords }, { wrappedFor }, { pickerPreviewPng }] = await Promise.all([import('./longest'), import('./data'), import('./preview')]);
      const [first] = await longestRecords();
      const example = first ? await wrappedFor(first.chainId, first.tokenId) : null;
      if (example) await pickerPreviewPng(example);
    })().catch((error: unknown) => {
      /* Survivable: the first visitor pays for the drawing instead. */
      console.warn(`[warmup] wrapped preview failed: ${(error as Error).message}`);
    });
  }, AFTER_MS);
  timer.unref();
}
