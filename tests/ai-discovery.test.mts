import assert from 'node:assert/strict';
import test from 'node:test';

import * as robotsModule from '../src/app/robots';
import { llmsText } from '../src/lib/discovery/llms';
import { FEATURE_GROUPS } from '../src/lib/features/catalogue';
import { faqJsonLd, hireFaq } from '../src/lib/guides/hire-faq';
import { buildIntegrationKit } from '../src/lib/integration/kit';
import { MCP_ENDPOINT, MCP_REGISTRY_NAME } from '../src/lib/mcp/catalogue';
import { SITE_DEFINITION, SITE_DESCRIPTION, SITE_PURPOSE } from '../src/lib/site';
import * as configModule from '../next.config';

/* This package is not an ES module, so a default export arrives wrapped once more under tsx. */
function defaultOf<T>(module: { default: T }): T {
  const value = module.default as T | { default: T };
  return value && typeof value === 'object' && 'default' in value ? value.default : (value as T);
}
const robots = defaultOf(robotsModule);
const nextConfig = defaultOf(configModule);

/*
 * Someone asks an assistant where to hire an AI agent on BNB Chain, and the
 * assistant answers from pages it has read. A review found that no Pokter
 * page said so in its title, that agent profiles reached the assistants'
 * crawlers with their metadata buried in the body, that www served a
 * duplicate of every page, and that robots.txt shut out builder profiles.
 */

/* Both escrows, each with the tokens its chain takes, as the live kit builds them. */
const escrows = buildIntegrationKit('https://pokter.xyz', [
  { chainId: 56, network: 'BNB Chain', commerce: '0x0000000000000000000000000000000000000001', router: '0x0000000000000000000000000000000000000002', policy: '0x0000000000000000000000000000000000000003', paymentToken: '0x0000000000000000000000000000000000000004' },
  { chainId: 97, network: 'BNB Testnet', commerce: '0x0000000000000000000000000000000000000005', router: '0x0000000000000000000000000000000000000006', policy: '0x0000000000000000000000000000000000000007', paymentToken: '0x0000000000000000000000000000000000000008' },
]).escrows;

test('the title and description say what the site is for, in the words of the question', () => {
  assert.equal(SITE_PURPOSE, 'Hire AI agents on BNB Chain');
  assert.match(SITE_DEFINITION, /^Pokter is a marketplace for hiring AI agents on BNB Chain/);
  assert.match(SITE_DESCRIPTION, /^Hire AI agents on BNB Chain\./);
  assert.ok(SITE_DESCRIPTION.length <= 160, 'fits a search result');
});

test('the hire guide answers the common questions, and publishes the same answers as FAQPage data', () => {
  const faq = hireFaq(escrows);
  assert.equal(faq[0].question, 'Where can I hire an AI agent on BNB Chain?');
  assert.match(faq[0].answer, /^On Pokter, at pokter\.xyz\./);

  const tokens = faq.find((q) => q.question === 'Which tokens can I pay with?')!.answer;
  assert.ok(tokens.indexOf('BNB Chain:') < tokens.indexOf('BNB Testnet:'), 'mainnet first');
  for (const escrow of escrows) for (const token of escrow.tokens) assert.ok(tokens.includes(token.symbol), `${token.symbol} on ${escrow.chainId}`);
  assert.match(tokens, /BNB Testnet: [^.]*, test tokens with no value\./);

  const assistant = faq.find((q) => q.question.startsWith('Can my AI assistant'))!.answer;
  assert.ok(assistant.includes(MCP_ENDPOINT) && assistant.includes(MCP_REGISTRY_NAME));

  /* The fee is read from the contract on the page; an answer must never state it as a number. */
  assert.doesNotMatch(faq.find((q) => q.question === 'Does Pokter take a fee?')!.answer, /\d+(\.\d+)?\s*%/);

  const data = faqJsonLd(faq);
  assert.equal(data['@type'], 'FAQPage');
  assert.deepEqual(data.mainEntity.map((q) => q.name), faq.map((q) => q.question));
  assert.deepEqual(data.mainEntity.map((q) => q.acceptedAnswer.text), faq.map((q) => q.answer));
});

test('llms.txt opens with the definition, answers where to hire, and names PokterBoard and the MCP server', () => {
  const body = llmsText({ base: 'https://pokter.xyz', api: 'https://pokter.xyz/api/v1', escrows });
  assert.ok(body.startsWith(`# Pokter\n\n> ${SITE_DEFINITION}\n`));
  assert.match(body, /### Where can I hire an AI agent on BNB Chain\?\n\nOn Pokter, at pokter\.xyz\./);
  assert.ok(body.includes(`official MCP Registry: \`${MCP_REGISTRY_NAME}\``));
  for (const path of ['/board', '/mcp', '/agents', '/about']) assert.ok(body.includes(`](https://pokter.xyz${path})`), path);
});

test('llms.txt says everything somebody can do on Pokter, with what it costs and where it starts', () => {
  const body = llmsText({ base: 'https://pokter.xyz', api: 'https://pokter.xyz/api/v1', escrows });
  assert.ok(body.includes('## What you can do on Pokter') && body.includes('](https://pokter.xyz/features)'));
  for (const group of FEATURE_GROUPS) {
    assert.ok(body.includes(`### ${group.title}\n`), group.title);
    for (const feature of group.features) {
      const address = feature.href.startsWith('/') ? `https://pokter.xyz${feature.href}` : feature.href;
      assert.ok(body.includes(`- [${feature.name}](${address}): ${feature.what} Cost: ${feature.cost}.`), feature.name);
    }
  }
});

test('llms.txt carries the funnel with its read time, each figure named by where it came from', () => {
  const census = {
    observedAt: '2026-12-04T09:00:00.000Z',
    hireable: 122,
    steps: [
      { label: 'Registered on BNB Chain', value: 389169, provenance: 'onchain', note: 'A registration is a claim.' },
      { label: 'Called by Pokter', value: 1375, provenance: 'pokter-measured', note: 'Pokter’s own probes.' },
      { label: 'Answered when called', value: 1218, provenance: 'pokter-measured', note: 'Answered at least once.' },
      { label: 'Independently proven', value: null, provenance: 'attested', note: 'Two measurers agreeing.' },
    ],
  };
  const body = llmsText({ base: 'https://pokter.xyz', api: 'https://pokter.xyz/api/v1', escrows, census });

  assert.match(body, /Read 2026-12-04T09:00:00\.000Z\./, 'a count with no read time is a count nobody can check');
  assert.ok(body.includes('**Registered on BNB Chain**: 389,169 (`onchain`)'));
  assert.ok(body.includes('**Answered when called**: 1,218 (`pokter-measured`)'));
  assert.ok(body.includes('**Hireable right now**: 122 (`calculated`)'), 'the figure that says whether Pokter can be used at all');
  assert.ok(body.includes('**Independently proven**: not read'), 'a figure that could not be read is said, never shown as zero');
  for (const step of census.steps) assert.ok(body.includes(step.note), `${step.label} keeps its caveat`);
});

test('llms.txt is still served whole when the index cannot be read', () => {
  const body = llmsText({ base: 'https://pokter.xyz', api: 'https://pokter.xyz/api/v1', escrows });
  assert.ok(!body.includes('The record, as the index held it'), 'no block rather than a block of blanks');
  assert.ok(body.includes('## Start here') && body.includes('## Machine-readable'), 'the rest of the document survives');
});

test('crawlers that read HTML without running it get metadata in the head, Next’s own list included', () => {
  const limited = nextConfig.htmlLimitedBots!;
  for (const ua of [
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)',
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)',
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)',
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)',
    'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
    'Twitterbot/1.0',
  ]) assert.ok(limited.test(ua), ua);
  assert.ok(!limited.test('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'), 'a browser still streams');
});

test('www answers with a permanent redirect to the one site, ahead of every other redirect', async () => {
  const [first] = await nextConfig.redirects!();
  assert.deepEqual(first, { source: '/:path*', has: [{ type: 'host', value: 'www.pokter.xyz' }], destination: 'https://pokter.xyz/:path*', permanent: true });
});

test('robots.txt keeps the old /builder address out without shutting out builder profiles', () => {
  const rules = robots().rules;
  const disallow = (Array.isArray(rules) ? rules[0] : rules).disallow;
  assert.ok(Array.isArray(disallow) && disallow.includes('/api/') && disallow.includes('/builder$'));
  assert.ok(!disallow.includes('/builder'));
});
