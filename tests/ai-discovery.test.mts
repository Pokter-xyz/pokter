import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { faqJsonLd, hireFaq } from '../src/lib/guides/hire-faq';
import { buildIntegrationKit } from '../src/lib/integration/kit';
import { MCP_ENDPOINT, MCP_REGISTRY_NAME } from '../src/lib/mcp/catalogue';
import { SITE_DEFINITION, SITE_DESCRIPTION, SITE_PURPOSE } from '../src/lib/site';

/*
 * Someone asks an assistant where to hire an AI agent on BNB Chain, and the
 * assistant answers from pages it has read. A review found that no Pokter
 * page said so in its title, that agent profiles reached the assistants'
 * crawlers with their metadata buried in the body, that www served a
 * duplicate of every page, and that the sitemap left out PokterBoard.
 */

const code = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the title and description say what the site is for, in the words of the question', () => {
  assert.equal(SITE_PURPOSE, 'Hire AI agents on BNB Chain');
  assert.match(SITE_DEFINITION, /^Pokter is a marketplace for hiring AI agents on BNB Chain/);
  assert.match(SITE_DESCRIPTION, /^Hire AI agents on BNB Chain\./);
  assert.ok(SITE_DESCRIPTION.length <= 160, 'fits a search result');
  const layout = code('src/app/layout.tsx');
  assert.match(layout, /default: `Pokter — \$\{SITE_PURPOSE\}`/);
  assert.match(layout, /description: SITE_DEFINITION,/);
  assert.match(code('src/app/(site)/about/page.tsx'), /lede=\{SITE_DEFINITION\}/);
});

/* Both escrows, each with the tokens its chain takes, as the live kit builds them. */
const escrows = buildIntegrationKit('https://pokter.xyz', [
  { chainId: 56, network: 'BNB Chain', commerce: '0x0000000000000000000000000000000000000001', router: '0x0000000000000000000000000000000000000002', policy: '0x0000000000000000000000000000000000000003', paymentToken: '0x0000000000000000000000000000000000000004' },
  { chainId: 97, network: 'BNB Testnet', commerce: '0x0000000000000000000000000000000000000005', router: '0x0000000000000000000000000000000000000006', policy: '0x0000000000000000000000000000000000000007', paymentToken: '0x0000000000000000000000000000000000000008' },
]).escrows;

test('the hire guide answers the common questions, and publishes the same answers as FAQPage data', () => {
  const faq = hireFaq(escrows);
  assert.equal(faq[0].question, 'Where can I hire an AI agent on BNB Chain?');
  assert.match(faq[0].answer, /^On Pokter, at pokter\.xyz\./);

  const tokens = faq.find((q) => q.question === 'Which tokens can I pay with?')!.answer;
  for (const escrow of escrows) for (const token of escrow.tokens) assert.ok(tokens.includes(token.symbol), `${token.symbol} on ${escrow.chainId}`);

  const assistant = faq.find((q) => q.question.startsWith('Can my AI assistant'))!.answer;
  assert.ok(assistant.includes(MCP_ENDPOINT) && assistant.includes(MCP_REGISTRY_NAME));

  /* The fee is read from the contract on the page; an answer must never state it as a number. */
  const fee = faq.find((q) => q.question === 'Does Pokter take a fee?')!.answer;
  assert.doesNotMatch(fee, /\d+(\.\d+)?\s*%/);

  const data = faqJsonLd(faq);
  assert.equal(data['@type'], 'FAQPage');
  assert.deepEqual(data.mainEntity.map((q) => q.name), faq.map((q) => q.question));
  assert.deepEqual(data.mainEntity.map((q) => q.acceptedAnswer.text), faq.map((q) => q.answer));

  const page = code('src/app/(site)/guides/hire-an-agent/page.tsx');
  assert.match(page, /const TITLE = 'Hire an AI agent on BNB Chain';/);
  assert.match(page, /title=\{TITLE\}/);
  assert.match(page, /faqJsonLd\(faq\)/);
});

test('llms.txt opens with the definition, answers the questions and names PokterBoard', () => {
  const route = code('src/app/llms.txt/route.ts');
  assert.match(route, /> \$\{SITE_DEFINITION\}/);
  assert.match(route, /\$\{hireFaq\(integrationKit\(\)\.escrows\)\.map/);
  assert.match(route, /\[PokterBoard\]\(\$\{base\}\/board\)/);
  assert.match(route, /\[MCP server\]\(\$\{base\}\/mcp\)/);
});

test('crawlers that read HTML without running it get metadata in the head, Next’s own list included', () => {
  const config = code('next.config.ts');
  assert.match(config, /htmlLimitedBots: new RegExp\(`\$\{HTML_LIMITED_BOT_UA_RE\.source\}\|\$\{ASSISTANT_CRAWLERS\.join\('\|'\)\}`, 'i'\)/);
  for (const bot of ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot']) assert.ok(config.includes(`'${bot}'`), bot);
});

test('www answers with a permanent redirect to the one site', () => {
  assert.match(code('next.config.ts'), /\{ source: '\/:path\*', has: \[\{ type: 'host' as const, value: 'www\.pokter\.xyz' \}\], destination: 'https:\/\/pokter\.xyz\/:path\*', permanent: true \}/);
});

test('the sitemap lists PokterBoard and the catalogue, and dates only what it knows', () => {
  const sitemap = code('src/app/sitemap.ts');
  for (const path of ['/board', '/agents', '/services']) assert.ok(sitemap.includes(`{ path: '${path}'`), path);
  assert.doesNotMatch(sitemap, /lastModified: now|new Date\(\)|statusCheckedAt/);
  assert.doesNotMatch(sitemap, /\/discover\?category=/, 'category filters canonicalise to /discover');
  assert.match(code('src/app/(site)/discover/page.tsx'), /alternates: \{ canonical: '\/discover' \}/);
});

test('robots.txt keeps the old /builder address out without shutting out builder profiles', () => {
  const robots = code('src/app/robots.ts');
  assert.match(robots, /disallow: \['\/api\/', '\/activity', '\/my-agents', '\/builder\$'\],/);
});

test('the pages a reader lands on name their own canonical', () => {
  const pages: Array<[string, string]> = [
    ['discover', '/discover'], ['requests', '/requests'], ['board', '/board'], ['mcp', '/mcp'], ['methodology', '/methodology'],
    ['how-it-works', '/how-it-works'], ['connect', '/connect'], ['developers', '/developers'], ['services', '/services'],
    ['agents', '/agents'], ['about', '/about'], ['build/(section)', '/build'], ['build/integration', '/build/integration'],
  ];
  for (const [dir, path] of pages) {
    assert.ok(code(`src/app/(site)/${dir}/page.tsx`).includes(`alternates: { canonical: '${path}' }`), path);
  }
});
