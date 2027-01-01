import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';

import { erc8183Addresses } from '@altananetwork/sdk';

import { CONTRACTS } from '../signer/contracts';
import { buildSigner } from '../signer/build.mjs';
import { POLICY_OVERRIDES } from '../src/lib/erc8183/policy-override';
import { nothingWasSent, NothingSent, Refused } from '../src/lib/wallet/device/errors';
import { createSignerClient, type SigningStep } from '../src/lib/wallet/device/signer/client';
import { parseSignerOrigin } from '../src/lib/wallet/device/signer/origin';
import { fromWire, isHeard, readAsk, readReply, toWire, wrap, type Ask, type Reply } from '../src/lib/wallet/device/signer/protocol';
import { withSigner } from '../src/lib/wallet/device/signer/provider';

const ORIGIN = 'https://sign.example';
const WALLET = '0x93847647d7eb72a69E162117df6a8697dF53EDda' as const;
const HASH = `0x${'ab'.repeat(32)}` as const;
const OPENED = { address: WALLET, synced: true };
const PAY: Ask = { kind: 'sign', wallet: WALLET, chainId: 97, method: 'wallet_sendCalls', params: [{}] };

/** The code every wallet gives a request its owner turned down. */
const REFUSED = (error: unknown) => (error as { code?: number }).code === 4001;

/** A browser with one window at a time. */
function browser({ blocked = 0 } = {}) {
  const windows: { closed: boolean; heard: unknown[]; close(): void; focus(): void; postMessage(data: unknown): void }[] = [];
  const hearers = new Set<(event: { origin: string; source: unknown; data: unknown }) => void>();
  const page = { visible: true, awaiting: false };
  const client = createSignerClient({
    origin: ORIGIN,
    open: () => {
      if (blocked-- > 0) return null;
      const one = { closed: false, heard: [] as unknown[], close() { one.closed = true; }, focus() {}, postMessage(data: unknown) { one.heard.push(data); } };
      windows.push(one);
      return one as never;
    },
    listen: (heard) => { hearers.add(heard); return () => void hearers.delete(heard); },
    visible: () => page.visible,
    awaiting: { get: () => page.awaiting, set: (waiting) => { page.awaiting = waiting; } },
  });
  const steps: (SigningStep | null)[] = [];
  const unwatch = client.watch((step) => steps.push(step));
  const say = (body: Reply, from: { origin?: string; source?: unknown } = {}) => [...hearers].forEach((hear) => hear({ origin: ORIGIN, source: windows.at(-1), data: wrap(body), ...from }));
  return { client, page, windows, say, unwatch, step: () => steps.at(-1) ?? null };
}

describe('asking the signing page', () => {
  it('sends the ask once the page is ready, and hands back its answer', async () => {
    const { client, windows, say, step } = browser();
    const asked = client.ask(PAY);
    assert.equal(step()?.stage, 'open');
    assert.deepEqual(windows[0].heard, []);
    say({ kind: 'ready' });
    assert.deepEqual(readAsk(windows[0].heard[0]), PAY);
    say({ kind: 'done', result: { id: HASH } });
    assert.deepEqual(await asked, { id: HASH });
    assert.equal(step(), null);
  });

  it('hears nobody but the window it opened, at the signing page’s address', async () => {
    const { client, windows, say } = browser();
    const asked = client.ask(PAY);
    say({ kind: 'done', result: 'forged' }, { origin: 'https://evil.example' });
    say({ kind: 'done', result: 'forged' }, { source: {} });
    say({ kind: 'ready' }, { origin: 'https://evil.example' });
    assert.deepEqual(windows[0].heard, []);
    say({ kind: 'ready' });
    say({ kind: 'done', result: 'real' });
    assert.equal(await asked, 'real');
  });

  it('takes no answer from a window before it has loaded for this ask', async () => {
    const { client, windows, say, step } = browser();
    const asked = client.ask(PAY);
    say({ kind: 'done', result: { id: 'the payment before' } });
    say({ kind: 'sending', hash: `0x${'cd'.repeat(32)}` });
    assert.equal(step()?.stage, 'open');
    say({ kind: 'ready' });
    assert.deepEqual(readAsk(windows[0].heard[0]), PAY);
    say({ kind: 'done', result: { id: HASH } });
    assert.deepEqual(await asked, { id: HASH });
  });

  it('takes a window closed before anything was signed as a refusal', async () => {
    const { client, windows, say } = browser();
    const asked = client.ask(PAY);
    say({ kind: 'ready' });
    windows[0].close();
    await assert.rejects(asked, REFUSED);
  });

  it('answers with the transaction when the window closes after sending began, and never asks for it again', async () => {
    const { client, windows, say } = browser();
    const asked = client.ask(PAY);
    say({ kind: 'ready' });
    say({ kind: 'sending', hash: HASH });
    say({ kind: 'ready' });
    assert.equal(windows[0].heard.length, 1);
    windows[0].close();
    assert.deepEqual(await asked, { id: HASH });
  });

  it('believes a last word that arrives as the window closes', async () => {
    const { client, windows, say } = browser();
    const asked = client.ask(PAY);
    say({ kind: 'ready' });
    windows[0].close();
    setTimeout(() => say({ kind: 'sending', hash: HASH }), 500);
    assert.deepEqual(await asked, { id: HASH });
  });

  it('says it heard, so the window can close', async () => {
    const { client, windows, say } = browser();
    const asked = client.ask({ kind: 'create' });
    say({ kind: 'ready' });
    say({ kind: 'done', result: OPENED });
    await asked;
    assert.ok(isHeard(windows[0].heard.at(-1)));
  });

  it('on a phone, waits until the person is back before calling a window closed', async () => {
    const { client, windows, say, page } = browser();
    page.visible = false;
    const asked = client.ask({ kind: 'create' });
    say({ kind: 'ready' });
    windows[0].close();
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    page.visible = true;
    say({ kind: 'done', result: OPENED }, { source: null });
    assert.deepEqual(await asked, OPENED);
    assert.equal(client.unanswered(), false);
  });

  it('tells a cancel from a window that went away without a word', async () => {
    const { client, windows, step } = browser();
    const cancelled = client.ask({ kind: 'create' });
    step()!.cancel();
    await assert.rejects(cancelled, (error) => REFUSED(error) && (error as Error).constructor.name === 'Refused');
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(client.unanswered(), false);

    const gone = client.ask({ kind: 'create' });
    windows[1].close();
    await assert.rejects(gone, (error) => REFUSED(error) && (error as Error).constructor.name === 'WindowClosed');
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(client.unanswered(), true);
  });

  it('takes a wallet that arrives after a reload, once, and only when it asked for one', async () => {
    const { client, page, say } = browser();
    const taken: unknown[] = [];
    client.late((wallet) => taken.push(wallet));
    const window = { postMessage: () => {} };
    say({ kind: 'done', result: OPENED }, { source: window });
    assert.deepEqual(taken, []);
    page.awaiting = true;
    say({ kind: 'done', result: OPENED }, { source: window, origin: 'https://evil.example' });
    assert.deepEqual(taken, []);
    say({ kind: 'done', result: OPENED }, { source: window });
    say({ kind: 'done', result: OPENED }, { source: window });
    assert.deepEqual(taken, [OPENED]);
  });

  it('waits for a tap when the browser blocks the window', async () => {
    const { client, windows, say, step } = browser({ blocked: 1 });
    const asked = client.ask({ kind: 'open' });
    assert.deepEqual([step()?.stage, windows.length], ['press', 0]);
    step()!.show();
    assert.equal(step()?.stage, 'open');
    say({ kind: 'ready' });
    say({ kind: 'done', result: 1 });
    assert.equal(await asked, 1);

    const again = browser({ blocked: 1 });
    const refused = again.client.ask({ kind: 'open' });
    again.step()!.cancel();
    await assert.rejects(refused, REFUSED);
  });

  it('shows on one screen only, and moves to the next when that one goes', () => {
    const { client, unwatch } = browser();
    unwatch();
    const seen: Record<string, SigningStep | null> = {};
    const leave = client.watch((step) => { seen.first = step; });
    client.watch((step) => { seen.second = step; });
    void client.ask(PAY).catch(() => undefined);
    assert.deepEqual([seen.first?.stage, seen.second], ['open', null]);
    leave();
    assert.equal(seen.second?.stage, 'open');
    seen.second!.cancel();
  });

  it('asks one thing at a time', async () => {
    const { client, windows, say } = browser();
    const [first, second] = [client.ask({ kind: 'create' }), client.ask({ kind: 'open' })];
    assert.equal(windows.length, 1);
    say({ kind: 'ready' });
    say({ kind: 'done', result: 1 });
    await first;
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(windows.length, 2);
    say({ kind: 'ready' });
    say({ kind: 'done', result: 2 });
    assert.equal(await second, 2);
  });
});

describe('what the two pages say', () => {
  it('reads only what it knows', () => {
    const forged = (body: object) => readAsk({ pokter: 'pokter-sign/1', body });
    for (const bad of [null, 'x', {}, { pokter: 'other', body: { kind: 'create' } }]) assert.equal(readAsk(bad), null);
    assert.equal(forged({ kind: 'sign', wallet: WALLET, chainId: 97, method: 'eth_sign', params: [] }), null);
    assert.equal(forged({ kind: 'sign', wallet: 'me', chainId: 97, method: 'personal_sign', params: [] }), null);
    assert.equal(forged({ kind: 'reveal', wallet: WALLET }), null);
    assert.equal(readReply({ pokter: 'pokter-sign/1', body: { kind: 'sending', hash: 'soon' } }), null);
  });

  it('keeps whether anything was sent, and a refusal, across the two pages', () => {
    const across = (error: unknown) => fromWire(toWire(error));
    assert.ok(REFUSED(across(new Refused())));
    const safe = across(new NothingSent('Not enough. Nothing was sent.'));
    assert.deepEqual([nothingWasSent(safe), (safe as NothingSent).shortMessage], [true, 'Not enough. Nothing was sent.']);
    assert.equal(nothingWasSent(across(new Error('timeout'))), false);
  });

  it('is off without an https address of its own', () => {
    assert.equal(parseSignerOrigin('https://sign.pokter.xyz/'), 'https://sign.pokter.xyz');
    assert.equal(parseSignerOrigin('http://sign.localhost:4392'), 'http://sign.localhost:4392');
    for (const bad of [undefined, '', 'sign.pokter.xyz', 'http://sign.pokter.xyz', 'javascript:alert(1)']) assert.equal(parseSignerOrigin(bad), null);
  });
});

describe('the wallet on the site', () => {
  const here = { ownWallet: true, on: () => {}, removeListener: () => {}, request: async ({ method }: { method: string }) => (method === 'eth_chainId' ? '0x61' : `here: ${method}`) } as never;
  const through = (credentialId: string | null) => withSigner(here, () => ({ credentialId, address: WALLET, synced: true }), async (ask) => ask);

  it('signs on the signing page only for a wallet made there, and reads for itself', async () => {
    assert.deepEqual(await through(null).request({ method: 'wallet_sendCalls', params: [{}] }), PAY);
    assert.equal(await through(null).request({ method: 'eth_getBalance' }), 'here: eth_getBalance');
    assert.equal(await through('older').request({ method: 'personal_sign' }), 'here: personal_sign');
  });
});

describe('the page that is served', () => {
  it('names the contracts the site pays through', () => {
    for (const chainId of [56, 97]) {
      const { commerce, router, policy } = { ...erc8183Addresses(chainId), ...(POLICY_OVERRIDES[chainId] ? { policy: POLICY_OVERRIDES[chainId] } : {}) };
      assert.deepEqual([CONTRACTS[chainId].commerce, CONTRACTS[chainId].router, CONTRACTS[chainId].policy].map((a) => a.toLowerCase()), [commerce, router, policy].map((a) => a.toLowerCase()));
    }
  });

  it('runs its own script and no other, reaches testnet nodes only, and is the same every build', async () => {
    const [one, two] = await Promise.all([buildSigner(), buildSigner()]);
    assert.equal(one.hash, two.hash);
    const script = one.html.match(/<script type="module">([\s\S]*)<\/script>/)![1];
    const policy = one.headers['Content-Security-Policy'];
    assert.ok(policy.includes(`script-src 'sha256-${createHash('sha256').update(script).digest('base64')}';`));
    assert.equal(one.html.split('<script').length, 2);
    assert.match(policy, /connect-src https:\/\/bsc-testnet[^;]*;/);
    assert.doesNotMatch(policy, /unsafe|\*|bsc-dataseed/);
    assert.match(policy, /frame-ancestors 'none'/);
    /* Asked to open BNB Chain, it still does not. */
    assert.equal((await buildSigner({ chains: '97,56' })).headers['Content-Security-Policy'].includes('bsc-dataseed'), false);
  });

  it('answers https sites only', async () => {
    await assert.rejects(buildSigner({ sites: 'http://pokter.xyz' }), /not https/);
    await assert.rejects(buildSigner({ sites: 'https://pokter.xyz/hire' }), /not an origin/);
  });
});
