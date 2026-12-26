import 'server-only';

import { boundedFetch } from '@/lib/net/bounded';
import { readRpcResponse } from '@/lib/protocol/stream';

/**
 * What GitHub says about a repository a builder listed.
 *
 * The builder's URL is never fetched. Its owner and name are checked and put
 * into an address on api.github.com, so a registration cannot point this
 * server anywhere else.
 */

export interface RepositoryRef {
  owner: string;
  repo: string;
}

export interface RepositoryFacts {
  fullName: string;
  url: string;
  /** The last push to any branch, which is not always a change to the code people run. */
  pushedAt: string | null;
  /** An SPDX id, or whether GitHub found no license or found one it cannot name. */
  license: { state: 'named'; id: string } | { state: 'unidentified' } | { state: 'none' };
  archived: boolean;
  fork: boolean;
}

/** `missing` is GitHub's own answer; `unavailable` is any check that did not finish. */
export type RepositoryLookup = { state: 'found'; facts: RepositoryFacts } | { state: 'missing' } | { state: 'unavailable' };

const API = 'https://api.github.com';
/** Supported versions: https://docs.github.com/en/rest/about-the-rest-api/api-versions. An unsupported one answers 410. */
const API_VERSION = '2026-03-10';
/** For the whole lookup, including a second request after a rename or a refused token. */
const TIMEOUT_MS = 3_000;
/** About 7 KB is usual; a fork also carries its parent and source. */
const MAX_BYTES = 128 * 1024;

const FOUND_FOR_MS = 6 * 3_600_000;
const MISSING_FOR_MS = 3_600_000;
const UNAVAILABLE_FOR_MS = 10 * 60_000;
const MAX_CACHED = 500;

const OWNER = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;

/** The repository a github.com link points into, or null for anything else. */
export function parseGitHubRepository(link: string): RepositoryRef | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com') return null;
  const [, owner = '', name = ''] = url.pathname.split('/');
  const repo = name.replace(/\.git$/i, '');
  if (!OWNER.test(owner) || !REPO.test(repo) || repo === '.' || repo === '..') return null;
  return { owner, repo };
}

function licenseFrom(value: unknown): RepositoryFacts['license'] {
  if (value === null) return { state: 'none' };
  const id = (value as { spdx_id?: unknown } | undefined)?.spdx_id;
  return typeof id === 'string' && id !== '' && id !== 'NOASSERTION' ? { state: 'named', id } : { state: 'unidentified' };
}

/** What GitHub's answer says. One without the fields GitHub documents counts as a check that did not finish. */
function factsFrom(body: unknown): RepositoryLookup {
  const r = body as Record<string, unknown> | null;
  if (typeof r !== 'object' || r === null) return { state: 'unavailable' };
  /* A token may see private repositories. Nothing about one belongs on a public page. */
  if (r.private === true) return { state: 'missing' };
  if (r.private !== false || typeof r.full_name !== 'string' || typeof r.archived !== 'boolean' || typeof r.fork !== 'boolean' || r.license === undefined) {
    return { state: 'unavailable' };
  }
  const named = parseGitHubRepository(`https://github.com/${r.full_name}`);
  if (!named) return { state: 'unavailable' };
  const fullName = `${named.owner}/${named.repo}`;
  return {
    state: 'found',
    facts: {
      fullName,
      url: `https://github.com/${fullName}`,
      pushedAt: typeof r.pushed_at === 'string' && !Number.isNaN(Date.parse(r.pushed_at)) ? r.pushed_at : null,
      license: licenseFrom(r.license),
      archived: r.archived,
      fork: r.fork,
    },
  };
}

function ask(address: string, token: string | undefined, deadline: AbortSignal): Promise<Response> {
  return boundedFetch(address, {
    timeoutMs: TIMEOUT_MS,
    signal: deadline,
    cache: 'no-store',
    redirect: 'manual',
    headers: {
      accept: 'application/vnd.github+json',
      'user-agent': 'Pokter (+https://pokter.xyz)',
      'x-github-api-version': API_VERSION,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
  });
}

/** No request is sent before this time, after GitHub said the limit was reached. */
let pausedUntil = 0;

function pauseFor(response: Response): void {
  const now = Date.now();
  const after = Number(response.headers.get('retry-after')) * 1000;
  const reset = response.headers.get('x-ratelimit-remaining') === '0' ? Number(response.headers.get('x-ratelimit-reset')) * 1000 - now : 0;
  const wait = Math.max(after || 0, reset || 0);
  if (wait > 0) pausedUntil = now + Math.min(wait, 3_600_000);
}

async function readFromGitHub({ owner, repo }: RepositoryRef): Promise<RepositoryLookup> {
  if (pausedUntil > Date.now()) return { state: 'unavailable' };
  const address = `${API}/repos/${owner}/${repo}`;
  const deadline = AbortSignal.timeout(TIMEOUT_MS);
  let token = process.env.GITHUB_TOKEN?.trim() || undefined;
  let response = await ask(address, token, deadline);
  if (response.status === 401 && token) {
    /* An expired token must not turn the feature off: public facts need none. */
    token = undefined;
    response = await ask(address, token, deadline);
  }
  if (response.status === 301 || response.status === 302 || response.status === 307) {
    /* A renamed repository. GitHub points at its id, on the same API. */
    const moved = response.headers.get('location') ?? '';
    if (!/^https:\/\/api\.github\.com\/repositories\/\d+$/.test(moved)) return { state: 'unavailable' };
    response = await ask(moved, token, deadline);
  }
  if (response.status === 404) return { state: 'missing' };
  if (response.status === 403 || response.status === 429) pauseFor(response);
  if (response.status !== 200) return { state: 'unavailable' };
  return factsFrom(await readRpcResponse(response, { maxBytes: MAX_BYTES }));
}

const cache = new Map<string, { until: number; value: RepositoryLookup }>();
const pending = new Map<string, Promise<RepositoryLookup>>();

function remember(key: string, value: RepositoryLookup): void {
  const kept = value.state === 'found' ? FOUND_FOR_MS : value.state === 'missing' ? MISSING_FOR_MS : UNAVAILABLE_FOR_MS;
  cache.delete(key);
  if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value!);
  cache.set(key, { until: Date.now() + kept, value });
}

/** GitHub's facts about a repository, from memory when they are recent. Never throws. */
export async function lookUpRepository(ref: RepositoryRef): Promise<RepositoryLookup> {
  const key = `${ref.owner}/${ref.repo}`.toLowerCase();
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const asking = pending.get(key);
  if (asking) return asking;
  const work = readFromGitHub(ref)
    .catch((): RepositoryLookup => ({ state: 'unavailable' }))
    .then((value) => {
      remember(key, value);
      return value;
    })
    .finally(() => pending.delete(key));
  pending.set(key, work);
  return work;
}

/** Empties the memory between tests. */
export function forgetRepositories(): void {
  cache.clear();
  pending.clear();
  pausedUntil = 0;
}
