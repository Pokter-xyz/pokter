import assert from 'node:assert/strict';
import test from 'node:test';

import { HTML_LIMITED_CRAWLERS, isCrawler } from '../src/lib/seo/crawlers';
import * as configModule from '../next.config';

/*
 * An agent profile streams a loading skeleton while it checks the agent, and
 * sends the profile after it in a hidden block that a script swaps in. A
 * crawler that does not run scripts was left with "Checking this agent" as the
 * page. Crawlers now get the finished page, so which requests count as one
 * decides what search engines and assistants can read.
 */

const UA = {
  gptbot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)',
  chatgptUser: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot',
  claudebot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)',
  perplexity: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)',
  googlebot: 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.69 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  bingbot: 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
  twitterbot: 'Twitterbot/1.0',
  chrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  safariIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
};

test('search engines and assistants are crawlers, whether or not they run scripts', () => {
  for (const name of ['gptbot', 'chatgptUser', 'claudebot', 'perplexity', 'googlebot', 'bingbot', 'twitterbot'] as const) {
    assert.ok(isCrawler(UA[name]), name);
  }
});

test('a person’s browser is not, and neither is a request with no user agent', () => {
  assert.ok(!isCrawler(UA.chrome));
  assert.ok(!isCrawler(UA.safariIphone));
  assert.ok(!isCrawler(null));
  assert.ok(!isCrawler(''));
});

test('the head-metadata list in the Next config is the same list, and leaves out crawlers that run scripts', () => {
  /* This package is not an ES module, so a default export arrives wrapped once more under tsx. */
  const loaded = configModule as unknown as { default: { default?: { htmlLimitedBots?: RegExp }; htmlLimitedBots?: RegExp } };
  const config = loaded.default.default ?? loaded.default;
  assert.equal(config.htmlLimitedBots?.source, HTML_LIMITED_CRAWLERS.source);
  assert.equal(config.htmlLimitedBots?.flags, HTML_LIMITED_CRAWLERS.flags);
  assert.ok(HTML_LIMITED_CRAWLERS.test(UA.gptbot) && HTML_LIMITED_CRAWLERS.test(UA.claudebot) && HTML_LIMITED_CRAWLERS.test(UA.twitterbot));
  assert.ok(!HTML_LIMITED_CRAWLERS.test(UA.googlebot), 'Googlebot runs scripts and gets streamed metadata');
  assert.ok(!HTML_LIMITED_CRAWLERS.test(UA.chrome));
});
