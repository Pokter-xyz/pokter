import type { NextConfig } from 'next';
import { HTML_LIMITED_BOT_UA_RE } from 'next/dist/shared/lib/router/utils/html-bots';

/** The crawlers and fetchers AI assistants answer from, by the user-agent token each one sends. */
const ASSISTANT_CRAWLERS = [
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User',
  'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'anthropic-ai',
  'PerplexityBot', 'Perplexity-User',
  'CCBot', 'Amazonbot', 'meta-externalagent', 'MistralAI-User', 'DuckAssistBot', 'cohere-ai',
];

/**
 * The content policy, written against what this app actually loads.
 *
 * `img-src` has to allow any https host: agent avatars come from whatever
 * address an operator published in the registry, which is the one thing here
 * that is deliberately not under Pokter's control. They are already loaded
 * with a no-referrer policy so the host learns nothing about the visitor.
 *
 * `script-src` still carries 'unsafe-inline'. Next's bootstrap and streamed
 * RSC payloads are inline, and removing it needs a nonce threaded through a
 * middleware on every request. That is worth doing and is not done here — this
 * policy is a floor, not the finished job. It already stops framing, plugin
 * content, base-tag rewriting and form posts to third parties.
 */
function contentSecurityPolicy(): string {
  const dev = process.env.NODE_ENV !== 'production';

  return [
    "default-src 'self'",
    // eval is React Fast Refresh in development only.
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    /*
     * WalletConnect's modal is a web component that ships its own typeface
     * from fonts.reown.com. Blocked, the pairing dialog still works and
     * renders in a fallback face, with eight CSP violations in the console
     * for anybody debugging something else.
     */
    "font-src 'self' data: https://fonts.reown.com",
    // Chain RPC, the registry indexer and the wallet relay are all https, and
    // the dev server's hot-reload channel is a websocket. `wss:` is what
    // carries WalletConnect: its pairing runs over a socket to
    // relay.walletconnect.org, and without it the modal opens, draws no QR
    // and disables its own copy-link button.
    `connect-src 'self' https:${dev ? ' ws: wss:' : ' wss:'}`,
    "frame-ancestors 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    /*
     * Production only. This directive rewrites ws: to wss: as well as http: to
     * https:, which silently kills the dev server's hot-reload socket on
     * localhost — the page still renders, so it looks like HMR is broken
     * rather than like a policy doing its job.
     */
    ...(dev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

const nextConfig: NextConfig = {
  /*
   * Announcing the framework and its version tells an attacker which
   * advisories to try first and tells a visitor nothing.
   */
  poweredByHeader: false,

  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=()',
          },
          /* Popups keep their link to this page: the signing page (`/signer`) opens in one and answers through it. A page that opens Pokter still gets no hold on it. */
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
          { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
          /*
           * Two years, with subdomains, and preload-eligible. A product that
           * asks someone to sign a transaction should never be reachable over
           * plaintext, and without this the first request of a session still
           * can be.
           */
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          { key: 'Content-Security-Policy', value: contentSecurityPolicy() },
        ],
      },
      /*
       * Images Pokter publishes for other sites to show.
       *
       * `same-origin` above stops any other page embedding a Pokter
       * response, which is right for everything except these: the house
       * agents' and the evidence agent's marks, which their ERC-8004
       * registrations point at, the generated avatars builders register as
       * their image, and the app icon one builder registered. Under
       * `same-origin` the registry indexer's proxy, every other marketplace
       * and any preview off pokter.xyz drew a broken image, while pokter.xyz
       * itself loaded them fine, so nothing here showed the fault. Later
       * entries override earlier ones for the same header.
       */
      ...['/agents/:file([a-z0-9-]+\\.svg)', '/api/avatars/:seed*', '/apple-icon.png'].map((source) => ({
        source,
        headers: [{ key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' }],
      })),
    ];
  },

  /**
   * Standalone output bundles a minimal server with only the dependencies the
   * app actually reaches, which is what makes the container small enough to
   * deploy quickly.
   */
  output: 'standalone',

  /**
   * The Wrapped cards are set in static cuts of the site's two fonts, read
   * from disk when an image is drawn. Nothing imports them, so the trace
   * that fills the standalone bundle has to be told they are needed.
   */
  outputFileTracingIncludes: {
    '/wrapped/**': ['./src/app/fonts/static/*.ttf'],
  },

  /**
   * The Altana SDK and node:sqlite must stay external to the server bundle:
   * both resolve native or Node-builtin modules that a bundler cannot inline,
   * and bundling them produces a build that only fails at runtime.
   */
  serverExternalPackages: ['@altananetwork/sdk', 'node:sqlite', 'undici'],

  /*
   * Crawlers that read the HTML without running it get the title, description
   * and canonical in the head, where they look for them.
   *
   * For everyone else Next streams metadata into the body once it resolves,
   * and its own list of exceptions stops at search and link-preview bots. The
   * assistants' crawlers were not on it, so an agent profile reached GPTBot or
   * ClaudeBot with its title 117 KB into the body, after the loading skeleton.
   * Setting this replaces Next's list, so the list is kept and extended.
   */
  htmlLimitedBots: new RegExp(`${HTML_LIMITED_BOT_UA_RE.source}|${ASSISTANT_CRAWLERS.join('|')}`, 'i'),

  /*
   * The hiring activity page now lives at /activity, which is what the nav
   * has always called it and what a visitor types to reach it.
   *
   * It used to sit at /my-agents and the redirect ran the other way, on the
   * reasoning that the address was already in sent emails and the installed
   * app's shortcuts. That held until the nav gained a genuine "My agents"
   * destination for the agents somebody publishes — at which point a link
   * labelled Activity pointing at /my-agents, beside a link labelled My
   * agents pointing somewhere else, was a trap for whoever edits this next.
   *
   * Nothing breaks: the redirect below carries every already-sent email and
   * every installed shortcut, query string intact, to the same content.
   */
  async redirects() {
    /*
     * Every address the previous frontend published keeps working. Email
     * links, shared agent pages and bookmarks land on the page that now
     * does that job. Query strings are carried across by Next, so
     * `?email=verified` and `?q=` survive the move.
     */
    /*
     * `/agents` is no longer among them. It redirected to /discover from the
     * previous frontend and now has a page of its own that lists the whole
     * catalogue — which is what a link to /agents was asking for. The
     * redirect would have shadowed it silently: the route exists, builds and
     * renders, and every request to it is answered with a 307 somewhere else.
     *
     * `/leaderboard` has just left for the same reason, and it is worth
     * recording that the warning above did not prevent it. The route was
     * built, it compiled, it was registered in the sitemap and both footers,
     * and every request to it returned a 307 to `/discover?sort=evidence` —
     * caught only by loading the page over `next start`, because nothing in
     * lint, typecheck, the test suite or the build can see a redirect
     * shadowing a route. A link labelled Leaderboard in the footer that
     * lands on Discover is the trap this comment describes.
     *
     * `?sort=evidence` was the nearest thing Discover had to a ranking.
     * The page now does that job properly, and separates the two questions
     * Discover's one sort was conflating, so the old address is answered by
     * the page it was always asking for.
     */
    const moved: Array<[string, string]> = [
      ['/categories/:category', '/discover?category=:category'],
      ['/census', '/methodology'],
      ['/app', '/workspace'],
      ['/activity', '/workspace/jobs'],
      ['/my-agents', '/workspace'],
      ['/saved', '/workspace/saved'],
      ['/builder', '/build'],
      ['/compatibility', '/build/import'],
      // Builder Studio became the Build section: every old Studio address lands on its page there.
      ['/studio', '/build'],
      ['/studio/:path*', '/build/:path*'],
      ['/about/how-it-works', '/how-it-works'],
      ['/set-and-earn/guide', '/set-and-earn'],
      // Briefs became Requests: the page lists work people want done; a brief is what you write inside one.
      ['/briefs', '/requests'],
      ['/briefs/:id', '/requests/:id'],
      // A misspelling in a link that was shared publicly.
      ['/dicover', '/discover'],
    ];
    return [
      /*
       * One site, at one address. www answered with a full copy of every
       * page, and most pages name no canonical, so a search engine had two
       * of each to choose between.
       */
      { source: '/:path*', has: [{ type: 'host' as const, value: 'www.pokter.xyz' }], destination: 'https://pokter.xyz/:path*', permanent: true },
      ...moved.map(([source, destination]) => ({ source, destination, permanent: false })),
    ];
  },

  /*
   * The monorepo root is ambiguous here — a stray lockfile sits above this
   * directory — so Turbopack is told explicitly where the project starts.
   */
  turbopack: {
    root: __dirname,
  },
};

export default nextConfig;
