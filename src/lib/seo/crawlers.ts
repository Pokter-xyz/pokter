import { HTML_LIMITED_BOT_UA_RE } from 'next/dist/shared/lib/router/utils/html-bots';
import { isBot } from 'next/dist/shared/lib/router/utils/is-bot';

/**
 * The crawlers and fetchers AI assistants answer from, by the user-agent token
 * each one sends. `next.config.ts` keeps its own copy for `htmlLimitedBots`:
 * Next loads the config on its own and cannot resolve an import from `src`
 * there. `tests/crawlers.test.mts` holds the two lists equal.
 */
export const ASSISTANT_CRAWLERS = [
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User',
  'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'anthropic-ai',
  'PerplexityBot', 'Perplexity-User',
  'CCBot', 'Amazonbot', 'meta-externalagent', 'MistralAI-User', 'DuckAssistBot', 'cohere-ai',
];

const ASSISTANT_CRAWLER_RE = new RegExp(ASSISTANT_CRAWLERS.join('|'), 'i');

/**
 * Crawlers that read the HTML without running it, so need metadata in the
 * head: Next's own list of them, plus the assistants' crawlers, which it
 * leaves out. The same expression as `htmlLimitedBots` in the Next config.
 */
export const HTML_LIMITED_CRAWLERS = new RegExp(`${HTML_LIMITED_BOT_UA_RE.source}|${ASSISTANT_CRAWLERS.join('|')}`, 'i');

/**
 * Whether a request comes from a crawler: a search engine's, whether or not it
 * runs scripts (Next's list), or an assistant's.
 *
 * A page that streams a loading state first should send a crawler the
 * finished page instead. A crawler that does not run scripts never sees the
 * loading state replaced, and one that does still indexes the first HTML.
 */
export function isCrawler(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  return isBot(userAgent) || ASSISTANT_CRAWLER_RE.test(userAgent);
}
