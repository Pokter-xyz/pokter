import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';

const { forgetRepositories, lookUpRepository, parseGitHubRepository } = await import('../../src/lib/github/repository');
const { repositoryNotes } = await import('../../src/lib/github/wording');
const { sourceRow } = await import('../../src/features/agent/SourceRepository');

type Call = { url: string; headers: Headers; redirect?: string };
const REF = { owner: 'builder', repo: 'agent' };
const realFetch = globalThis.fetch;
const realNow = Date.now;
const realToken = process.env.GITHUB_TOKEN;
let calls: Call[] = [];

/** Answers each request in turn; the last answer repeats. */
function github(...answers: Array<() => Response | Promise<Response>>) {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers), redirect: init?.redirect });
    return answers[Math.min(calls.length, answers.length) - 1]();
  }) as typeof fetch;
}

const repository = (changes: Record<string, unknown> = {}) => () =>
  Response.json({
    full_name: 'builder/agent',
    html_url: 'https://github.com/builder/agent',
    pushed_at: '2026-12-12T09:30:00Z',
    license: { key: 'mit', name: 'MIT License', spdx_id: 'MIT' },
    private: false,
    archived: false,
    fork: false,
    description: 'Not kept',
    ...changes,
  });
const status = (code: number, headers: Record<string, string> = {}) => () => Response.json({ message: 'no' }, { status: code, headers });
const line = async (ref = REF) => repositoryNotes(ref, await lookUpRepository(ref))?.join(' · ') ?? null;

beforeEach(() => {
  calls = [];
  delete process.env.GITHUB_TOKEN;
  forgetRepositories();
});
afterEach(() => {
  globalThis.fetch = realFetch;
  Date.now = realNow;
  if (realToken === undefined) delete process.env.GITHUB_TOKEN;
  else process.env.GITHUB_TOKEN = realToken;
});

test('a GitHub link is read down to its owner and repository', () => {
  for (const link of [
    'https://github.com/builder/agent',
    'https://www.github.com/builder/agent',
    'https://github.com/builder/agent/',
    'https://github.com/builder/agent.git',
    'https://github.com/builder/agent/tree/main/src?tab=readme#top',
    'https://GITHUB.com/builder/agent',
  ]) {
    assert.deepEqual(parseGitHubRepository(link), REF, link);
  }
  assert.deepEqual(parseGitHubRepository('https://github.com/a-b/c.d_e-f'), { owner: 'a-b', repo: 'c.d_e-f' });
});

test('other hosts, lookalikes and bad names are not GitHub repositories', () => {
  for (const link of [
    'http://github.com/builder/agent',
    'https://gitlab.com/builder/agent',
    'https://gist.github.com/builder/agent',
    'https://api.github.com/builder/agent',
    'https://github.com.evil.example/builder/agent',
    'https://evilgithub.com/builder/agent',
    'https://github.com@evil.example/builder/agent',
    'https://someone@github.com/builder/agent',
    'https://github.com:8443/builder/agent',
    'https://gіthub.com/builder/agent', // A Cyrillic letter in place of the first "i".
    'https://github.com/builder',
    'https://github.com/',
    'https://github.com//builder/agent',
    'https://github.com/-builder/agent',
    'https://github.com/build_er/agent',
    `https://github.com/${'a'.repeat(40)}/agent`,
    `https://github.com/builder/${'a'.repeat(101)}`,
    'https://github.com/builder/.git',
    'https://github.com/builder/a%2F..%2Fuser',
    'https://github.com/builder/agent%3Fq',
    'not a link',
  ]) {
    assert.equal(parseGitHubRepository(link), null, link);
  }
});

test('a public repository gives its last push and license, from an address built here', async () => {
  github(repository());
  assert.deepEqual(await lookUpRepository(REF), {
    state: 'found',
    facts: { fullName: 'builder/agent', url: 'https://github.com/builder/agent', pushedAt: '2026-12-12T09:30:00Z', license: { state: 'named', id: 'MIT' }, archived: false, fork: false },
  });
  assert.equal(await line(), 'Last push 12 Dec 2026 · MIT license · Read from GitHub');
  assert.equal(calls[0].url, 'https://api.github.com/repos/builder/agent');
  assert.equal(calls[0].headers.get('accept'), 'application/vnd.github+json');
  assert.equal(calls[0].headers.get('x-github-api-version'), '2026-03-10');
  assert.ok(calls[0].headers.get('user-agent'));
  assert.equal(calls[0].headers.get('authorization'), null);
});

test('an archived repository and a fork are both named', async () => {
  github(repository({ archived: true, fork: true }));
  assert.equal(await line(), 'Archived · Fork of another repository · Last push 12 Dec 2026 · MIT license · Read from GitHub');
});

test('no license and a license GitHub cannot name are told apart', async () => {
  github(repository({ license: null }), repository({ license: { key: 'other', name: 'Other', spdx_id: 'NOASSERTION' } }));
  assert.match((await line())!, /· No license listed ·/);
  assert.match((await line({ owner: 'builder', repo: 'second' }))!, /· License not identified ·/);
});

test('a missing push date is left out', async () => {
  github(repository({ pushed_at: null }));
  assert.equal(await line(), 'MIT license · Read from GitHub');
});

test('only a 404 says there is no public repository', async () => {
  github(status(404));
  assert.equal(await line(), 'GitHub shows no public repository at this address');
});

test('a failed check says nothing about the repository', async () => {
  const failures: Array<[string, () => Response | Promise<Response>]> = [
    ['forbidden', status(403)],
    ['too many requests', status(429)],
    ['server error', status(500)],
    ['retired API version', status(410)],
    ['blocked for legal reasons', status(451)],
    ['timed out', () => Promise.reject(new DOMException('late', 'TimeoutError'))],
    ['no network', () => Promise.reject(new TypeError('fetch failed'))],
    ['not JSON', () => new Response('<html>')],
    ['not a repository', () => Response.json({ hello: 'there' })],
    ['too large', repository({ description: 'x'.repeat(200 * 1024) })],
  ];
  for (const [name, answer] of failures) {
    forgetRepositories();
    calls = [];
    github(answer);
    assert.deepEqual(await lookUpRepository(REF), { state: 'unavailable' }, name);
    assert.equal(await line(), null, name);
  }
});

test('GitHub gets three seconds in all, even across a rename', async () => {
  const keepAlive = setTimeout(() => undefined, 10_000);
  const seen: AbortSignal[] = [];
  globalThis.fetch = ((_input: string | URL | Request, init?: RequestInit) => {
    seen.push(init!.signal!);
    if (seen.length === 1) return Promise.resolve(new Response(null, { status: 301, headers: { location: 'https://api.github.com/repositories/7' } }));
    return new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)));
  }) as typeof fetch;
  const started = performance.now();
  assert.deepEqual(await lookUpRepository(REF), { state: 'unavailable' });
  clearTimeout(keepAlive);
  assert.equal(seen.length, 2);
  assert.ok(performance.now() - started < 4_500);
});

test('a renamed repository is followed on GitHub’s API and nowhere else', async () => {
  github(() => new Response(null, { status: 301, headers: { location: 'https://api.github.com/repositories/42' } }), repository({ full_name: 'new-home/agent' }));
  assert.equal(await line(), 'Now at new-home/agent · Last push 12 Dec 2026 · MIT license · Read from GitHub');
  assert.deepEqual(calls.map((c) => c.url), ['https://api.github.com/repos/builder/agent', 'https://api.github.com/repositories/42']);
  assert.ok(calls.every((c) => c.redirect === 'manual'));

  forgetRepositories();
  calls = [];
  github(() => new Response(null, { status: 301, headers: { location: 'https://evil.example/repositories/42' } }), repository());
  assert.equal(await line(), null);
  assert.equal(calls.length, 1);
});

test('a recent answer is reused, and asked for again once it is old', async () => {
  let now = realNow();
  Date.now = () => now;
  github(repository());
  await lookUpRepository(REF);
  await lookUpRepository({ owner: 'Builder', repo: 'Agent' });
  now += 5.9 * 3_600_000;
  await lookUpRepository(REF);
  assert.equal(calls.length, 1);
  now += 0.2 * 3_600_000;
  await lookUpRepository(REF);
  assert.equal(calls.length, 2);
});

test('a failure is kept for less time than a success', async () => {
  let now = realNow();
  Date.now = () => now;
  github(status(500), repository());
  assert.equal(await line(), null);
  assert.equal(await line(), null);
  assert.equal(calls.length, 1);
  now += 11 * 60_000;
  assert.match((await line())!, /MIT license/);
  assert.equal(calls.length, 2);
});

test('visitors who arrive together share one request', async () => {
  github(repository());
  await Promise.all([lookUpRepository(REF), lookUpRepository(REF), lookUpRepository(REF)]);
  assert.equal(calls.length, 1);
});

test('once GitHub’s limit is reached, nothing is asked until it resets', async () => {
  let now = realNow();
  Date.now = () => now;
  github(status(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.ceil(now / 1000) + 1_800) }), repository());
  assert.equal(await line(), null);
  assert.equal(await line({ owner: 'builder', repo: 'second' }), null);
  assert.equal(calls.length, 1);
  now += 1_900_000;
  assert.match((await line())!, /MIT license/);
});

test('a token is sent when set, and an expired one does not turn the check off', async () => {
  process.env.GITHUB_TOKEN = 'test-token';
  github(status(401), repository());
  assert.match((await line())!, /MIT license/);
  assert.deepEqual(calls.map((c) => c.headers.get('authorization')), ['Bearer test-token', null]);
});

test('a private repository a token can see is never described', async () => {
  process.env.GITHUB_TOKEN = 'test-token';
  github(repository({ private: true, full_name: 'builder/secret-name' }));
  assert.equal(await line(), 'GitHub shows no public repository at this address');
});

test('a link to another host stays as it was, with no hint and no request', () => {
  github(repository());
  assert.deepEqual(Object.keys(sourceRow('https://gitlab.com/builder/agent')), ['label', 'value']);
  assert.ok('hint' in sourceRow('https://github.com/builder/agent'));
  assert.equal(calls.length, 0);
});
