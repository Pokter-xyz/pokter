/** Both bundlers' words for a part of the page that did not load. A rethrown error keeps its words more often than its name. */
const WORDS = /(?:^|: )(?:Failed to load chunk|Loading (?:CSS )?chunk) /;

/**
 * Whether an error is a file of this page that would not load.
 *
 * Parts of a page load when they are first needed, by a file name that holds
 * only for the release the page came from. After the next release the server
 * no longer has it, and only a reload brings a page whose files exist: React
 * keeps a part that failed as failed.
 */
export function isMissingPageFile(error: unknown): boolean {
  let cause = error;
  for (let depth = 0; depth < 5 && cause && typeof cause === 'object'; depth += 1) {
    const { name, message, cause: next } = cause as { name?: unknown; message?: unknown; cause?: unknown };
    if (name === 'ChunkLoadError' || (typeof message === 'string' && WORDS.test(message))) return true;
    cause = next;
  }
  return false;
}
