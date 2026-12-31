/**
 * Builds the signing page into one HTML file and the headers it is served
 * with, in `signer/dist`.
 *
 *   npx tsx signer/build.mts
 *
 * SIGNER_SITES  the sites that may ask it to sign (https://pokter.xyz)
 * SIGNER_CHAINS the networks it signs for (97). `device/chains.ts` still
 *               refuses BNB Chain, whatever is set here.
 *
 * The same source always gives the same file, so its hash, printed at the
 * end, is what a reviewer compares with the page that is served.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import { bsc, bscTestnet } from 'viem/chains';

import { browserRpcUrls } from '../src/lib/wallet/browser-rpc';
import { parseDeviceWalletChains } from '../src/lib/wallet/device/chains';

const here = dirname(fileURLToPath(import.meta.url));

export interface SignerBuild { html: string; headers: Record<string, string>; hash: string }

export async function buildSigner({ sites = 'https://pokter.xyz', chains = '97' } = {}): Promise<SignerBuild> {
  const listed = sites.split(',').map((site) => site.trim()).filter(Boolean);
  for (const site of listed) {
    const url = new URL(site);
    if (url.origin !== site) throw new Error(`${site} is not an origin.`);
    if (url.protocol !== 'https:' && !/(?:^|\.)localhost$/.test(url.hostname)) throw new Error(`${site} is not https.`);
  }
  const { outputFiles } = await build({
    entryPoints: [join(here, 'page.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2022',
    platform: 'browser',
    minify: true,
    legalComments: 'none',
    charset: 'utf8',
    tsconfig: join(here, '..', 'tsconfig.json'),
    define: {
      'process.env.SIGNER_SITES': JSON.stringify(listed.join(',')),
      'process.env.NEXT_PUBLIC_DEVICE_WALLET_CHAINS': JSON.stringify(chains),
      'process.env.NODE_ENV': '"production"',
      'process.env': '{}',
    },
  });
  /* A closing tag inside the script would end it early. */
  const script = outputFiles[0].text.replace(/<\/(script)/gi, '<\\/$1');
  const style = readFileSync(join(here, 'style.css'), 'utf8').trim();
  const html = readFileSync(join(here, 'page.html'), 'utf8').replace('%STYLE%', () => style).replace('%SCRIPT%', () => script);
  return { html, headers: headersFor(script, style, parseDeviceWalletChains(chains)), hash: createHash('sha256').update(html).digest('hex') };
}

const allow = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

function headersFor(script: string, style: string, chains: number[]): Record<string, string> {
  const nodes = chains.flatMap((id) => browserRpcUrls(id, (id === 56 ? bsc : bscTestnet).rpcUrls.default.http[0])).map((url) => new URL(url).origin);
  return {
    'Content-Type': 'text/html; charset=utf-8',
    /* This script and no other, talking to BNB Chain's nodes and nobody else, never inside another page. */
    'Content-Security-Policy': [
      "default-src 'none'", `script-src ${allow(script)}`, `style-src ${allow(style)}`, `connect-src ${[...new Set(nodes)].join(' ')}`,
      "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'", "require-trusted-types-for 'script'", "trusted-types 'none'",
    ].join('; '),
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'publickey-credentials-get=(self), publickey-credentials-create=(self), camera=(), microphone=(), geolocation=(), payment=()',
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
    /* Keeps the link to the window that opened it, which is how it answers. */
    'Cross-Origin-Opener-Policy': 'unsafe-none',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Origin-Agent-Cluster': '?1',
    'Cache-Control': 'no-cache',
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { html, headers, hash } = await buildSigner({ sites: process.env.SIGNER_SITES, chains: process.env.SIGNER_CHAINS });
  mkdirSync(join(here, 'dist'), { recursive: true });
  writeFileSync(join(here, 'dist', 'index.html'), html);
  writeFileSync(join(here, 'dist', 'headers.json'), `${JSON.stringify(headers, null, 2)}\n`);
  console.log(`signer/dist/index.html  ${(html.length / 1024).toFixed(0)} KB  sha256 ${hash}`);
}
