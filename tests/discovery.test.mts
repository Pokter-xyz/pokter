import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import type { MetadataRoute } from 'next';

import * as robotsModule from '../src/app/robots';
import { apiEndpoints } from '../src/lib/api/endpoints';
import { FEATURE_GROUPS, FEATURES, featuresJsonLd } from '../src/lib/features/catalogue';
import { GUIDES } from '../src/lib/guides/catalogue';
import { touchstone } from '../src/lib/house/agents/touchstone';

/*
 * What a crawler or a model finds first — the sitemap, llms.txt, the
 * developer page — names pages and endpoints that exist, and lists the
 * guides and tools from the modules that define them. A review found
 * /requests, /build/integration and /developers missing from them, and
 * the developer page's hand-kept endpoint list missing the receipts.
 */

const root = new URL('../src/app/', import.meta.url).pathname;
const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

/* Every URL the app serves, as patterns: route groups dropped, [param] matching one segment. */
function routes(dir = root, prefix: string[] = []): RegExp[] {
  const found: RegExp[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name.startsWith('@')) continue;
      const segment = /^\(.*\)$/.test(name) ? [] : [name.startsWith('[') ? '[^/]+' : name.replace(/\./g, '\\.')];
      found.push(...routes(full, [...prefix, ...segment]));
    } else if (/^(page|route)\.tsx?$/.test(name) || name === 'sitemap.ts') {
      found.push(new RegExp(`^/${prefix.join('/')}$`.replace('^//', '^/')));
    }
  }
  return found;
}
const served = routes();
const exists = (path: string) => served.some((r) => r.test(path.replace(/\{[^}]+\}/g, 'x').replace(/\/$/, '') || '/'));

test('every page the sitemap lists exists', () => {
  const text = source('app/sitemap.ts');
  const paths = [...text.matchAll(/\{ path: '([^']*)'/g)].map((m) => m[1] || '/');
  assert.ok(paths.length > 20);
  assert.ok(!exists('/not-a-page') && !exists('/api/v1/nothing'), 'the check can fail');
  for (const path of paths) assert.ok(exists(path), `${path} is served`);
  for (const path of ['/features', '/watch', '/check', '/guides', '/requests', '/build/integration', '/developers', '/mcp', '/connect']) assert.ok(paths.includes(path), `${path} is listed`);
  assert.match(text, /\.\.\.GUIDES\.map\(\(g\) => \(\{ path: g\.href, priority: 0\.9 \}\)\)/, 'every guide, from the one list');
  assert.match(text, /url: `\$\{base\}\/requests\/\$\{brief\.id\}`/, 'and each request still taking proposals');
});

test('every link in llms.txt is a page or endpoint that exists, and the guides and tools come from their modules', () => {
  const text = source('lib/discovery/llms.ts');
  /* Literal links; the guides' own line is a template over GUIDES, checked below. */
  const links = [...text.matchAll(/\]\(\$\{(base|api)\}([^)]*)\)/g)].filter((m) => !m[2].includes('${')).map((m) => (m[1] === 'api' ? `/api/v1${m[2]}` : m[2]) || '/');
  assert.ok(links.length > 10);
  for (const path of links) assert.ok(exists(path), `${path} is served`);
  for (const path of ['/requests', '/developers', '/api/v1/requests']) assert.ok(links.includes(path), `${path} is linked`);
  assert.match(text, /\$\{GUIDES\.map\(\(g\) => `- \[\$\{g\.title\}\]\(\$\{base\}\$\{g\.href\}\): \$\{g\.summary\}`\)/);
  assert.match(text, /\$\{MCP_TOOL_SUMMARIES\.map\(/);
  for (const g of GUIDES) assert.ok(exists(g.href), `${g.href} is served`);
});

test('every feature starts at a page that exists, says what it costs, and is named once', () => {
  assert.ok(FEATURES.length >= 25);
  assert.equal(new Set(FEATURES.map((f) => f.name)).size, FEATURES.length, 'no feature is listed twice');
  assert.equal(new Set(FEATURE_GROUPS.map((g) => g.id)).size, FEATURE_GROUPS.length);
  for (const feature of FEATURES) {
    assert.ok(feature.href.startsWith('https://') || exists(feature.href), `${feature.name} starts at ${feature.href}`);
    assert.ok(feature.what.length > 40 && feature.cost.length > 0, `${feature.name} says what it does and costs`);
    assert.ok(!feature.cost.endsWith('.'), `${feature.name}: llms.txt ends the line itself`);
  }
  /* The trading watch is a pilot that asks not to be indexed. */
  assert.ok(!FEATURES.some((f) => f.href === '/trading'));
  assert.equal(featuresJsonLd('https://pokter.xyz', 'x').featureList.length, FEATURES.length);
});

test('the README links every feature, so the repository describes the product the site does', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  for (const feature of FEATURES) {
    /* Task guides and the testnet hire are described inside the entries they belong to. */
    if (['Task guides', 'Try a hire on testnet'].includes(feature.name)) continue;
    const address = feature.href.startsWith('/') ? `https://pokter.xyz${feature.href}` : feature.href;
    assert.ok(readme.includes(`](${address})`), `${feature.name}: ${address}`);
  }
});

test('every endpoint the API index and the developer page describe has a route, and both read one list', () => {
  for (const endpoint of apiEndpoints('v1')) assert.ok(exists(endpoint.path), `${endpoint.path} is served`);
  assert.ok(apiEndpoints('v1').some((e) => e.path === '/api/v1/receipts'), 'the receipts endpoint the page had dropped');
  /* And the other way round: every v1 route is described, so a new one cannot ship undocumented. */
  const documented = new Set(['/api/v1', ...apiEndpoints('v1').map((e) => e.path.replace(/\{[^}]+\}/g, '[x]'))]);
  const v1 = new URL('../src/app/api/v1/', import.meta.url).pathname;
  const walk = (dir: string, at: string): string[] =>
    readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name), `${at}/${name.startsWith('[') ? '[x]' : name}`) : name === 'route.ts' ? [at] : []));
  for (const route of walk(v1, '/api/v1')) assert.ok(documented.has(route), `${route} is described in apiEndpoints`);
  assert.match(source('app/api/v1/route.ts'), /endpoints: apiEndpoints\(API_VERSION\),/);
  const developers = source('app/(site)/developers/page.tsx');
  assert.match(developers, /\.\.\.apiEndpoints\(API_VERSION\)\.map\(/);
  assert.match(developers, /GUIDES\.map\(/, 'and it points newcomers at the guides');
});

/*
 * Transpiled to CommonJS for the test runner, a default export arrives
 * wrapped, sometimes twice. Take whichever layer is the function.
 */
const unwrapDefault = (value: unknown): (() => MetadataRoute.Robots) =>
  typeof value === 'function' ? (value as () => MetadataRoute.Robots) : unwrapDefault((value as { default: unknown }).default);

test('crawlers may read every page, and the part of the API llms.txt sends them to', () => {
  const rules = unwrapDefault(robotsModule.default)().rules;
  const rule = Array.isArray(rules) ? rules[0]! : rules;
  const allow = [rule.allow ?? []].flat();
  const disallow = [rule.disallow ?? []].flat();
  assert.ok(allow.includes('/'), 'every page is crawlable');
  assert.ok(disallow.includes('/api/'), 'the API is for callers, not for indexing');
  /*
   * Except the two llms.txt names as the machine-readable record. Telling an
   * assistant to read a path and telling its crawler to stay out of it is a
   * contradiction, and the blanket rule above is the one that caused it.
   */
  for (const path of ['/api/v1/', '/api/mcp']) assert.ok(allow.includes(path), `${path} is crawlable`);
  for (const path of ['/activity', '/my-agents']) assert.ok(disallow.includes(path), `${path} says nothing without a wallet`);
});

test('the token check costs what Touchstone charges', () => {
  const check = FEATURES.find((f) => f.name === 'Check a token')!;
  assert.ok(check.cost.startsWith(`${touchstone.priceU} USDT,`), check.cost);
});
