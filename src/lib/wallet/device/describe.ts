import { decodeFunctionData, erc20Abi, formatUnits, hexToString, isHex, parseAbi, type Address, type Hex } from 'viem';

import { nativeSymbolFor } from '@/lib/network/presentation';
import { displaySymbol, paymentTokenAt } from '@/lib/network/tokens';
import { readSwap } from '@/lib/pancakeswap/swap';

import type { BatchCall } from './batch';

/*
 * What a device wallet is being asked to sign, in words.
 *
 * A wallet app shows its own screen before it signs. This wallet has no app,
 * so these words are that screen. Only calls Pokter itself makes are named;
 * anything else is said to be unrecognised rather than guessed at.
 */

/** The contracts Pokter's own flows call on one network. */
export interface KnownContracts {
  commerce: Address;
  router: Address;
  policy: Address;
  registry: Address;
  reviews: Address;
  swap: Address;
}

export interface Described {
  title: string;
  /** What it does, one fact a line. */
  lines: string[];
  /** False when any part of it is not something Pokter asks for. */
  known: boolean;
}

const JOB_ABI = parseAbi([
  'function createJob(address provider, address evaluator, uint256 expiredAt, string description, address hook)',
  'function createJobWithToken(address provider, address evaluator, uint256 expiredAt, string description, address hook, address paymentToken)',
  'function setBudget(uint256 jobId, uint256 budget, bytes data)',
  'function fund(uint256 jobId, uint256 budget, bytes data)',
  'function claimRefund(uint256 jobId)',
  'function submit(uint256 jobId, bytes32 deliverable, bytes data)',
]);
const ROUTER_ABI = parseAbi(['function registerJob(uint256 jobId, address policy)', 'function settle(uint256 jobId, bytes evidence)']);
const POLICY_ABI = parseAbi(['function dispute(uint256 jobId)']);
const REGISTRY_ABI = parseAbi([
  'function register(string agentURI)',
  'function setAgentURI(uint256 agentId, string newURI)',
]);
const REVIEWS_ABI = parseAbi(['function giveFeedback(uint256 agentId, int128 value, uint8 valueDecimals, string tag1, string tag2, string endpoint, string feedbackURI, bytes32 feedbackHash)']);

/** Above any token's supply: an approval with no limit, however it is written. */
const NO_LIMIT = 2n ** 200n;

const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function money(chainId: number, token: string, raw: bigint): string {
  const known = paymentTokenAt(chainId, token);
  if (raw >= NO_LIMIT) return known ? `any amount of ${displaySymbol(known)}` : `any amount of the token ${short(token)}`;
  return known ? `${formatUnits(raw, known.decimals)} ${displaySymbol(known)}` : `an amount of the token ${short(token)}`;
}

interface Step {
  title: string;
  lines: string[];
  known: boolean;
}

function decode(abi: Parameters<typeof decodeFunctionData>[0]['abi'], data: Hex): { name: string; args: readonly unknown[] } | null {
  try {
    const { functionName, args } = decodeFunctionData({ abi, data });
    return { name: functionName, args: (args ?? []) as readonly unknown[] };
  } catch {
    return null;
  }
}

function describeCall(call: BatchCall, chainId: number, at: KnownContracts, jobToken: string | null, wallet: string | null): Step {
  const native = nativeSymbolFor(chainId);
  const value = call.value > 0n ? `${formatUnits(call.value, 18)} ${native}` : null;
  if (call.data === '0x') return { title: `Send ${value ?? `0 ${native}`} to ${short(call.to)}`, lines: [], known: true };

  const step = knownCall(call, chainId, at, jobToken, wallet);
  if (!step) {
    return { title: `Call the contract ${short(call.to)}`, lines: ['Pokter does not recognise this request. Approve it only if you know why it is asked.', ...(value ? [`It takes ${value} with it.`] : [])], known: false };
  }
  /* Nothing Pokter asks for takes the network's coin along, except a swap, which names it. */
  if (value && !same(call.to, at.swap)) return { ...step, lines: [...step.lines, `It takes ${value} with it.`], known: false };
  return step;
}

function knownCall(call: BatchCall, chainId: number, at: KnownContracts, jobToken: string | null, wallet: string | null): Step | null {
  const ok = (title: string, ...lines: string[]): Step => ({ title, lines, known: true });
  if (same(call.to, at.commerce)) {
    const read = decode(JOB_ABI, call.data);
    const amount = (raw: unknown) => (jobToken ? money(chainId, jobToken, raw as bigint) : 'the agreed price');
    switch (read?.name) {
      case 'createJob':
      case 'createJobWithToken':
        return ok('Open a job in the escrow', `The agent paid on delivery is ${short(String(read.args[0]))}.`);
      case 'setBudget':
        return ok('Set the job’s price', `The price is ${amount(read.args[1])}.`);
      case 'fund':
        return ok(`Pay ${amount(read.args[1])} into the escrow`, `It pays for job #${read.args[0]}. If nothing is delivered by the deadline, you can take it back.`);
      case 'claimRefund':
        return ok(`Take back the payment for job #${read.args[0]}`, 'The escrow sends it to the wallet that paid.');
      case 'submit':
        return ok(`Deliver the work for job #${read.args[0]}`);
      default:
        return null;
    }
  }
  if (same(call.to, at.router)) {
    const read = decode(ROUTER_ABI, call.data);
    if (read?.name === 'registerJob') return ok('Protect the job with the dispute rules', 'So it can be paid out, disputed or refunded.');
    if (read?.name === 'settle') return ok(`Release the payment for job #${read.args[0]}`, 'The escrow pays the agent. This cannot be undone.');
    return null;
  }
  if (same(call.to, at.policy)) {
    const read = decode(POLICY_ABI, call.data);
    return read ? ok(`Dispute the delivery on job #${read.args[0]}`) : null;
  }
  if (same(call.to, at.registry)) {
    const read = decode(REGISTRY_ABI, call.data);
    if (read?.name === 'register') return ok('Register an agent', 'This wallet will own it.');
    if (read?.name === 'setAgentURI') return ok(`Update agent #${read.args[0]}’s public details`);
    return null;
  }
  if (same(call.to, at.reviews)) {
    const read = decode(REVIEWS_ABI, call.data);
    return read ? ok(`Publish a review of agent #${read.args[0]}`, 'It is public and stays on chain.') : null;
  }
  if (same(call.to, at.swap)) {
    const swap = readSwap(call.data);
    if (!swap) return null;
    if (!swap.buys) return ok('Take back what the swap did not use');
    if (!wallet || !same(swap.buys.recipient, wallet)) {
      return { title: `Swap on PancakeSwap and send the coins to ${short(swap.buys.recipient)}`, lines: ['The coins bought do not come to this wallet.'], known: false };
    }
    return call.value > 0n
      ? ok('Swap on PancakeSwap', `It costs at most ${formatUnits(call.value, 18)} ${nativeSymbolFor(chainId)}; what is not used comes back.`)
      : ok('Swap on PancakeSwap', 'It uses no more than the amount you allowed.');
  }
  if (!paymentTokenAt(chainId, call.to)) return null;
  const read = decode(erc20Abi, call.data);
  if (read?.name === 'transfer') return ok(`Send ${money(chainId, call.to, read.args[1] as bigint)} to ${short(String(read.args[0]))}`, 'Transfers cannot be reversed.');
  if (read?.name === 'approve') {
    const [spender, raw] = read.args as [Address, bigint];
    const who = same(spender, at.commerce) ? 'the escrow' : same(spender, at.swap) ? 'PancakeSwap' : null;
    if (raw === 0n) return ok(`Stop ${who ?? short(spender)} taking ${displaySymbol(paymentTokenAt(chainId, call.to)!)}`);
    const step = ok(`Let ${who ?? short(spender)} take ${money(chainId, call.to, raw)}`, raw < NO_LIMIT ? 'Exactly this much, and no more.' : 'There is no limit on it.');
    return { ...step, known: who !== null && raw < NO_LIMIT };
  }
  return null;
}

/** The token a set of calls pays a job in: the one it lets the escrow take. */
function tokenOf(calls: readonly BatchCall[], at: KnownContracts, chainId: number): string | null {
  for (const call of calls) {
    const read = paymentTokenAt(chainId, call.to) ? decode(erc20Abi, call.data) : null;
    if (read?.name === 'approve' && same(String(read.args[0]), at.commerce) && read.args[1] !== 0n) return call.to;
  }
  return null;
}

/**
 * One request to sign, one call or several together. A payment into the escrow leads, whatever steps come before it.
 * `wallet` is who signs: a swap is only Pokter's own when the coins come back to it.
 */
export function describeCalls(calls: readonly BatchCall[], chainId: number, at: KnownContracts, jobToken: string | null = null, wallet: string | null = null): Described {
  const token = tokenOf(calls, at, chainId) ?? jobToken;
  const steps = calls.map((call) => describeCall(call, chainId, at, token, wallet));
  const known = steps.every((step) => step.known);
  if (steps.length === 1) return { title: steps[0].title, lines: steps[0].lines, known };
  const pays = steps.find((step) => step.title.startsWith('Pay '));
  const rest = steps.filter((step) => step !== pays);
  return {
    title: pays ? pays.title : `${steps.length} steps in one`,
    lines: [...(pays ? pays.lines : []), ...rest.flatMap((step) => (step.known ? [`${step.title}.`] : [`${step.title}. ${step.lines[0]}`]))],
    known,
  };
}

export function describeMessage(data: string): Described {
  let text = data;
  try {
    if (isHex(data)) text = hexToString(data);
  } catch {
    /* Not text: shown as it came. */
  }
  return { title: 'Sign a message', lines: [text.length > 600 ? `${text.slice(0, 600)}…` : text], known: true };
}

interface TypedData {
  domain?: { name?: string; chainId?: number | string; verifyingContract?: string };
  primaryType?: string;
  message?: Record<string, unknown>;
}

/** Typed data. The kinds that move a token when somebody else submits them are said as the payments they are. */
export function describeTypedData(typed: TypedData, walletChainId: number): Described {
  const chainId = Number(typed.domain?.chainId ?? walletChainId);
  const message = typed.message ?? {};
  if (typed.primaryType === 'TransferWithAuthorization' || typed.primaryType === 'ReceiveWithAuthorization') {
    const token = String(typed.domain?.verifyingContract ?? '');
    const until = Number(message.validBefore ?? 0);
    return {
      title: `Pay ${money(chainId, token, BigInt(String(message.value ?? 0)))} to ${short(String(message.to ?? ''))}`,
      lines: ['Signing this is the payment: whoever holds it can collect the money.', ...(until ? [`It can be collected until ${new Date(until * 1000).toUTCString().slice(5, 22)} UTC.`] : [])],
      known: paymentTokenAt(chainId, token) !== null,
    };
  }
  /* Only Pokter's own typed data is known to move nothing. Permits, orders and the rest can hand tokens over, so they are never called safe. */
  if (typed.domain?.name !== 'Pokter') {
    return { title: `Sign ${typed.primaryType ?? 'data'} for ${typed.domain?.name ?? 'an unnamed app'}`, lines: ['Pokter does not recognise this request, and a signature like it can let somebody take your tokens. Approve it only if you know why it is asked.'], known: false };
  }
  const facts = Object.entries(message)
    .filter(([, value]) => ['string', 'number', 'boolean', 'bigint'].includes(typeof value))
    .slice(0, 6)
    .map(([key, value]) => {
      const said = String(value);
      return `${key}: ${said.length > 120 ? `${said.slice(0, 120)}…` : said}`;
    });
  return { title: 'Sign a decision on Pokter', lines: facts, known: true };
}
