/**
 * Hiring with a token the agent does not take, against the deployed BNB Chain
 * escrow and the deployed PancakeSwap pools, on a local fork. Nothing is
 * broadcast: anvil forks the chain into this machine, the buyer is
 * impersonated, and the fork is thrown away at the end.
 *
 * It runs `hireFromExternalWallet` itself, the code behind the hire page's
 * fund button, with an injected wallet that approves everything. Every
 * request the code sends to a public node is answered by the fork, except
 * the swap prices: a quote through an empty pool walks thousands of storage
 * slots, which a fork fetches one at a time, so those read-only calls go to
 * the real node at the block the fork is pinned to.
 *
 * Run: npx tsx --conditions=import tests/fork/pay-with.fork.mts
 * Needs anvil (Foundry). Not part of `npm test`, because it needs the network
 * to fork from.
 */
import { spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  createTestClient, decodeFunctionData, encodeFunctionData, erc20Abi, formatUnits, getAddress, http, keccak256, pad, parseAbi, parseUnits, toHex,
  publicActions, walletActions, type Address, type Hex,
} from 'viem';
import { bsc } from 'viem/chains';

const U = getAddress('0xcE24439F2D9C6a2289F741120FE202248B666666');
const USDT = getAddress('0x55d398326f99059fF775485246999027B3197955');
const USDC = getAddress('0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d');
const USD1 = getAddress('0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d');
const COMMERCE = getAddress('0xEa4DAa3100A767e86FDed867729ae7446476EBA6');
const ROUTER = getAddress('0x1b81D678ffb9C0263b24A97847620C99d213eB14');
const PROVIDER = getAddress('0x93847647d7eb72a69E162117df6a8697dF53EDda');
const PRICE = parseUnits('0.1', 18);
/* What production offers. Set before the app's modules are loaded, because they read it once. */
process.env.NEXT_PUBLIC_HIRE_TOKENS = [USDT, USDC, USD1].map((t) => `56:${t}`).join(',');

const FORK_URL = process.env.FORK_URL ?? 'https://bsc-mainnet.public.blastapi.io';
const PORT = Number(process.env.FORK_PORT ?? 8549);
const RPC = `http://127.0.0.1:${PORT}`;
/** What the forked node did, for telling a stalled upstream from a failing hire. */
const LOG = process.env.FORK_LOG ?? join(tmpdir(), `pokter-pay-with-fork-${PORT}.log`);
const JOBS = parseAbi(['function getJob(uint256) view returns ((uint256 id, address client, address provider, address evaluator, string description, uint256 budget, uint256 expiredAt, uint8 status, address hook, uint256 submittedAt, bytes32 deliverable))']);
const FUNDED = 1;

let failures = 0;
let checks = 0;
const note = (what: string, ok: boolean, detail = '') => {
  checks += 1;
  if (!ok) failures += 1;
  console.log(`${ok ? '✔' : '✖'} ${what}${detail ? ` — ${detail}` : ''}`);
};

async function main() {
  const { hireFromExternalWallet } = await import('../../src/lib/wallet/external');
  const { planPayWith, defaultPayOption } = await import('../../src/lib/hire/pay-with');
  const { PANCAKE_V3_QUOTER_V2 } = await import('../../src/lib/pancakeswap/swap');
  const { defaultHireToken, hireTokenAt } = await import('../../src/lib/network/tokens');
  const { networkFeeMinimum, WALLET_GAS } = await import('../../src/lib/wallet/network-fee');

  const realFetch = globalThis.fetch;
  const rpc = async (method: string, params: unknown[]) => {
    const answer = await realFetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }).then((r) => r.json());
    if (answer.error) throw Object.assign(new Error(answer.error.message), { code: answer.error.code });
    return answer.result;
  };
  const upstream = async (method: string, params: unknown[]) => realFetch(FORK_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(20_000) });
  /** What the real network charges now. The fork's own suggestion is a fixed figure of anvil's. */
  const gasPrice = BigInt((await upstream('eth_gasPrice', []).then((r) => r.json())).result);
  const pinned = toHex(BigInt((await upstream('eth_blockNumber', []).then((r) => r.json())).result) - 5n);
  const anvil = spawn('anvil', ['--fork-url', FORK_URL, '--fork-block-number', BigInt(pinned).toString(), '--port', String(PORT), '--chain-id', '56', '--auto-impersonate', '--disable-min-priority-fee', '--block-base-fee-per-gas', '0', '--retries', '5', '--fork-retry-backoff', '1000', '--timeout', '30000'], { stdio: ['ignore', openSync(LOG, 'w'), 'inherit'] });
  const client = createTestClient({ chain: bsc, mode: 'anvil', transport: http(RPC, { timeout: 60_000 }) }).extend(publicActions).extend(walletActions);
  try {
    for (let i = 0; i < 80; i += 1) {
      if (await rpc('eth_blockNumber', []).then(() => true, () => false)) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    console.log(`forked BNB Chain at block ${await client.getBlockNumber()}`);
    /* From here every node the app asks is the fork, or for a price, the real chain at the fork's block. */
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      const { method, params } = JSON.parse(String(init?.body)) as { method: string; params?: Array<{ to?: string }> };
      if (method === 'eth_call' && params?.[0]?.to?.toLowerCase() === PANCAKE_V3_QUOTER_V2.toLowerCase()) return upstream('eth_call', [params[0], pinned]);
      if (method === 'eth_gasPrice') return Response.json({ jsonrpc: '2.0', id: 1, result: toHex(gasPrice) });
      return realFetch(RPC, init);
    }) as typeof fetch;

    const balance = (who: Address, token: Address) => client.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [who] });
    const allowance = (who: Address, token: Address, spender: Address) => client.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [who, spender] });
    const deal = async (who: Address, token: Address, amount: bigint) => {
      for (let slot = 0n; slot < 20n; slot += 1n) {
        const index = keccak256(`0x${pad(who, { size: 32 }).slice(2)}${pad(toHex(slot), { size: 32 }).slice(2)}` as Hex);
        const old = await client.getStorageAt({ address: token, slot: index });
        await client.setStorageAt({ address: token, index, value: pad(toHex(amount), { size: 32 }) });
        if ((await balance(who, token)) === amount) return;
        await client.setStorageAt({ address: token, index, value: old ?? pad('0x0', { size: 32 }) });
      }
      /* A token that keeps its balances elsewhere: the escrow, which holds funded budgets, pays on the fork. */
      await client.setBalance({ address: COMMERCE, value: 10n ** 18n });
      const hash = await client.sendTransaction({ account: COMMERCE, to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [who, amount] }), chain: null, gasPrice });
      await client.waitForTransactionReceipt({ hash });
      if ((await balance(who, token)) !== amount) throw new Error(`could not give the buyer ${token}`);
    };

    let next = 0xb0b0b001;
    /** A new wallet holding only what is listed. */
    const wallet = async (native: bigint, tokens: Array<[Address, bigint]>) => {
      const who = getAddress(pad(toHex(next++), { size: 20 }));
      await client.setBalance({ address: who, value: native });
      for (const [token, amount] of tokens) await deal(who, token, amount);
      return who;
    };
    /** Every transaction the wallet sent, for adding up the gas. */
    const sent: Hex[] = [];
    /** The injected wallet: one account, approves each request, cannot batch. Returns what it was asked to send. */
    const connect = (who: Address) => {
      const asked: Array<{ to: Address; data: Hex; value: bigint }> = [];
      (globalThis as unknown as { ethereum: unknown }).ethereum = {
        request: async ({ method, params = [] }: { method: string; params?: unknown[] }) => {
          if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [who];
          if (method === 'wallet_getCapabilities' || method === 'wallet_sendCalls') throw Object.assign(new Error('unsupported'), { code: 4200 });
          if (method === 'eth_sendTransaction') {
            const [tx] = params as [{ to: Address; data: Hex; value?: Hex }];
            asked.push({ to: getAddress(tx.to), data: tx.data, value: BigInt(tx.value ?? '0x0') });
            /* At the network's price, so a wallet that cannot cover the limit is refused as a real one is. */
            const hash = await rpc(method, [{ ...tx, gasPrice: toHex(gasPrice) }]);
            sent.push(hash);
            return hash;
          }
          return rpc(method, params);
        },
      };
      return asked;
    };
    const offer = async (who: Address, payToken: Address) => planPayWith({ read: client as never, account: who, payToken: (payToken === U ? defaultHireToken(56) : hireTokenAt(56, payToken))!, requiredRaw: PRICE, nativeSymbol: 'BNB' });
    const hire = (payToken: Address, payWith: { source: 'native' | Address; maxIn: bigint } | undefined, onProgress?: (p: { acquiredRaw?: bigint }) => void, task = 'pay-with fork rehearsal') => hireFromExternalWallet({
      identityChainId: 56, agentTokenId: '1', agentName: 'Fork', category: 'monitoring', provider: PROVIDER, task, budgetU: 0.1, ttlSeconds: 3600, escrowChainId: 56, payWith, onProgress,
      ...(payToken === U ? {} : { intent: { provider: PROVIDER, task: 'pay-with fork rehearsal', amountRaw: PRICE.toString(), currency: payToken, chainId: 56, verifyingContract: COMMERCE, expiresAt: Math.floor(Date.now() / 1000) + 3600, negotiationHash: `0x${'11'.repeat(32)}` } }),
    } as never);
    const show = (raw: bigint) => formatUnits(raw, 18);

    /** One hire from a wallet that holds none of the agent's token, checked against what the chain says afterwards. */
    const scenario = async (title: string, payToken: Address, source: 'native' | Address, native: bigint, tokens: Array<[Address, bigint]>) => {
      console.log(`\n${title}`);
      const who = await wallet(native, tokens);
      const asked = connect(who);
      const plan = (await offer(who, payToken))!;
      const picked = plan.options.find((o) => o.source === source)!;
      note('the screen offers it and selects it', defaultPayOption(plan.options)?.source === source, plan.options.map((o) => `${o.name} up to ${show(o.maxIn)}`).join(', '));
      const before = source === 'native' ? 0n : await balance(who, source);
      const routerBefore = await client.getBalance({ address: ROUTER });
      const escrowBefore = await balance(COMMERCE, payToken);
      let acquired = 0n;
      const { jobId } = await hire(payToken, { source, maxIn: picked.maxIn }, (p) => { acquired = p.acquiredRaw ?? acquired; });
      const job = await client.readContract({ address: COMMERCE, abi: JOBS, functionName: 'getJob', args: [jobId] });
      note('the job is funded for exactly the price, for this buyer and provider', job.status === FUNDED && job.budget === PRICE && job.client === who && job.provider === PROVIDER, `job ${jobId}`);
      note('the escrow holds the price in the token the agent signed for', (await balance(COMMERCE, payToken)) - escrowBefore === PRICE);
      note('the swap bought exactly the price and none of it is left over', acquired === PRICE && (await balance(who, payToken)) === 0n);
      if (source === 'native') {
        const swap = asked[0];
        const kept = (await client.getBalance({ address: ROUTER })) - routerBefore;
        note('six requests, the first the swap, sent the ceiling, and the router kept none of it', asked.length === 6 && swap.to === ROUTER && swap.value === picked.maxIn && asked.slice(1).every((t) => t.value === 0n) && kept === 0n, `up to ${show(picked.maxIn)} BNB`);
      } else {
        const spent = before - (await balance(who, source));
        const approval = decodeFunctionData({ abi: erc20Abi, data: asked[0].data });
        note('the approval names the router and the ceiling, never more', asked[0].to === source && approval.functionName === 'approve' && approval.args[0] === ROUTER && approval.args[1] === picked.maxIn);
        note('the buyer paid no more than the screen said', spent > 0n && spent <= picked.maxIn, `${show(spent)} of up to ${show(picked.maxIn)}`);
        note('what is left approved is only the unspent part of it', (await allowance(who, source, ROUTER)) === picked.maxIn - spent, show(picked.maxIn - spent));
        note('seven requests, and no BNB sent with any of them', asked.length === 7 && asked.every((t) => t.value === 0n));
      }
      return who;
    };

    const GAS = parseUnits('0.05', 18);
    const repeat = await scenario('An agent paid in $U, a wallet holding USDT', U, USDT, GAS, [[USDT, parseUnits('5', 18)]]);
    await scenario('An agent paid in $U, a wallet holding USDC', U, USDC, GAS, [[USDC, parseUnits('5', 18)]]);
    await scenario('An agent paid in USDT, a wallet holding $U', USDT, U, GAS, [[U, parseUnits('1', 18)]]);
    await scenario('An agent paid in $U, a wallet holding only BNB', U, 'native', GAS, []);
    await scenario('An agent paid in USDC, a wallet holding only BNB', USDC, 'native', GAS, []);

    console.log('\nA second hire from the first wallet, with the unspent approval still there');
    {
      connect(repeat);
      const again = (await offer(repeat, U))!;
      const { jobId } = await hire(U, { source: USDT, maxIn: again.options.find((o) => o.source === USDT)!.maxIn });
      const job = await client.readContract({ address: COMMERCE, abi: JOBS, functionName: 'getJob', args: [jobId] });
      note('it is funded too', job.status === FUNDED && job.budget === PRICE, `job ${jobId}`);
    }

    console.log('\nWallets holding exactly what the screen calls enough for the fee, with the longest brief');
    {
      const longest = 'Check this position. '.repeat(100).slice(0, 2000);
      const least = networkFeeMinimum(gasPrice)!;
      const run = async (title: string, source: 'native' | Address, native: bigint, tokens: Array<[Address, bigint]>) => {
        const who = await wallet(native, tokens);
        connect(who);
        const option = (await offer(who, U))!.options.find((o) => o.source === source)!;
        note(`${title}: offered`, option.affordable);
        sent.length = 0;
        const { jobId } = await hire(U, { source, maxIn: option.maxIn }, undefined, longest);
        const job = await client.readContract({ address: COMMERCE, abi: JOBS, functionName: 'getJob', args: [jobId] });
        const gas = (await Promise.all(sent.map((hash) => client.getTransactionReceipt({ hash })))).reduce((sum, r) => sum + r.gasUsed, 0n);
        note(`${title}: funded, inside the gas allowed`, job.status === FUNDED && job.budget === PRICE && gas < WALLET_GAS, `${sent.length} transactions, ${gas} gas of the ${WALLET_GAS} allowed, ${show(gas * gasPrice)} BNB; held ${show(least)} for it`);
        return option;
      };
      await run('USDT', USDT, least, [[USDT, parseUnits('5', 18)]]);
      const probe = await wallet(GAS, []);
      const bnb = (await offer(probe, U))!.options.find((o) => o.source === 'native')!;
      await run('BNB', 'native', bnb.maxIn + least, []);
      const short = await wallet(bnb.maxIn + least - 1n, []);
      note('BNB, one wei less: not offered', (await offer(short, U))!.options.every((o) => !o.affordable));
    }

    console.log('\nWhat stops before the wallet is asked');
    {
      const who = await wallet(GAS, [[USDT, parseUnits('5', 18)], [USD1, 0n]].filter(([, n]) => n !== 0n) as Array<[Address, bigint]>);
      const asked = connect(who);
      const stops = async (payWith: { source: 'native' | Address; maxIn: bigint } | undefined) => hire(U, payWith).then(() => 'it went through', (e: Error) => e.message);
      note('a price past what the buyer was shown', (await stops({ source: USDT, maxIn: parseUnits('0.09', 18) })) === 'SWAP_PRICE_MOVED');
      note('a token with no pool against the agent’s', (await stops({ source: USD1, maxIn: PRICE * 2n })) === 'NO_SWAP_ROUTE');
      note('a token the wallet does not hold', (await stops({ source: USDC, maxIn: PRICE * 2n })) === 'INSUFFICIENT_SWAP_TOKEN');
      note('a short wallet that chose nothing', (await stops(undefined)) === 'INSUFFICIENT_HIRE_TOKEN');
      note('nothing was sent for any of them', asked.length === 0 && (await balance(who, USDT)) === parseUnits('5', 18));
    }
  } finally {
    globalThis.fetch = realFetch;
    anvil.kill('SIGKILL');
  }
  console.log(`\n${checks - failures}/${checks} passed on the fork; nothing was broadcast.`);
  if (failures) process.exitCode = 1;
}

main().then(() => process.exit(), (error) => {
  console.error(`STOPPED: ${error instanceof Error ? error.stack : error}`);
  process.exit(2);
});
