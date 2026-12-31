import type { Page } from '@playwright/test';
import { decodeFunctionData, encodeFunctionResult, keccak256, parseAbi, toHex, type Hex } from 'viem';

/*
 * The chain as a test wants the page to find it: every JSON-RPC request the
 * page sends to a public BNB Chain node is answered here instead, from a
 * fixed clock, a fixed set of escrow jobs and fixed balances. Reads only;
 * nothing reaches a real node, and anything not modelled is refused as a
 * node would refuse it.
 */

const ESCROW_ABI = parseAbi([
  'function getJob(uint256 jobId) view returns ((uint256 id, address client, address provider, address evaluator, string description, uint256 budget, uint256 expiredAt, uint8 status, address hook, uint256 submittedAt, bytes32 deliverable))',
  'function jobCounter() view returns (uint256)',
  'function disputeWindow() view returns (uint64)',
]);
const POLICY_ABI = parseAbi([
  'function disputed(uint256 jobId) view returns (bool)',
  'function rejectVotes(uint256 jobId) view returns (uint256)',
  'function disputeQuorumSnapshot(uint256 jobId) view returns (uint256)',
  'function voteQuorum() view returns (uint16)',
  'function dispute(uint256 jobId)',
]);
const TOKEN_ABI = parseAbi([
  'function balanceOf(address account) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
  'function supportsInterface(bytes4 interfaceId) view returns (bool)',
]);
const MULTICALL_ABI = parseAbi([
  'struct Call3 { address target; bool allowFailure; bytes callData; }',
  'struct Result { bool success; bytes returnData; }',
  'function aggregate3(Call3[] calls) payable returns (Result[] returnData)',
  'function getCurrentBlockTimestamp() view returns (uint256 timestamp)',
]);
const STATUS = ['OPEN', 'FUNDED', 'SUBMITTED', 'COMPLETED', 'REJECTED', 'EXPIRED'] as const;
/* PancakeSwap's quoter: a pool that sells the amount answers with its cost, and one that cannot reverts. */
const QUOTER = '0xb048bbc1ee6b733fffcfb9e9cef7375518e25997';
const QUOTER_ABI = parseAbi([
  'struct Quote { address tokenIn; address tokenOut; uint256 amount; uint24 fee; uint160 sqrtPriceLimitX96; }',
  'function quoteExactOutputSingle(Quote params) returns (uint256 amountIn, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)',
]);

const ZERO = '0x0000000000000000000000000000000000000000';
const NODES = /publicnode\.com|bnbchain\.org|binance\.org|defibit\.io|ninicoin\.io/;

export interface MockJob {
  client: `0x${string}`;
  status: (typeof STATUS)[number];
  expiredAt: number;
  provider?: `0x${string}`;
  description?: string;
  budget?: bigint;
  submittedAt?: number;
  disputed?: boolean;
  rejectVotes?: bigint;
  disputeQuorumSnapshot?: bigint;
  deliverable?: Hex;
}

/** An ERC-20 the page may read, by address. Every account holds `balance` of it. */
export interface MockToken {
  balance: bigint;
  decimals?: number;
  symbol?: string;
}

export interface MockChainState {
  chainId: number;
  /** The head block's timestamp, in seconds. */
  now: number;
  jobs?: Record<string, MockJob>;
  /** Wei per gas, as `eth_gasPrice` answers. Unset: refused. */
  gasPrice?: bigint;
  /** What `eth_getBalance` answers for any account, in wei. A function is asked each time. Unset: refused. */
  native?: bigint | (() => bigint);
  /** ERC-20s by address (any case). A token not listed is not modelled. */
  tokens?: Record<string, MockToken>;
  /** The escrow's `jobCounter()`. Unset: refused. */
  jobCounter?: bigint;
  /** The policy's `disputeWindow()`, in seconds. Unset: refused. */
  disputeWindow?: number;
  disputeQuorum?: number;
  /** What the 0.05% pool charges in BNB, in wei per whole token bought. 0n: no pool sells it. Unset: the quoter is not modelled. */
  bnbPerToken?: bigint;
  /**
   * Set, the chain takes signed transactions: every call is priced at
   * `gasEstimate`, and `take` is handed each one before its receipt says it
   * succeeded, to change what the page reads next. Unset: refused.
   */
  accepts?: { gasEstimate: bigint; take: (serialized: Hex) => void };
}

/** One request the page made, and which node it asked. */
export interface AskedRequest {
  host: string;
  method: string;
  /** An `eth_call`'s calldata. */
  data?: Hex;
}

class NotModelled extends Error {}
class Reverted extends Error {}

export async function mockChain(page: Page, chain: MockChainState) {
  const asked: string[] = [];
  const requests: AskedRequest[] = [];
  const tokens = new Map(Object.entries(chain.tokens ?? {}).map(([address, token]) => [address.toLowerCase(), token]));

  /** One contract call's return data. Throws `NotModelled` for anything this chain does not know. */
  const call = (to: string, data: Hex): Hex => {
    if (to.toLowerCase() === QUOTER && chain.bnbPerToken !== undefined) {
      const { functionName, args } = decodeFunctionData({ abi: QUOTER_ABI, data });
      if (chain.bnbPerToken === 0n || args[0].fee !== 500) throw new Reverted();
      return encodeFunctionResult({ abi: QUOTER_ABI, functionName, result: [(args[0].amount * chain.bnbPerToken) / 10n ** 18n, 0n, 0, 0n] });
    }
    const token = tokens.get(to.toLowerCase());
    if (token) {
      const { functionName } = decodeFunctionData({ abi: TOKEN_ABI, data });
      switch (functionName) {
        case 'balanceOf':
          return encodeFunctionResult({ abi: TOKEN_ABI, functionName, result: token.balance });
        case 'allowance':
          return encodeFunctionResult({ abi: TOKEN_ABI, functionName, result: 0n });
        case 'decimals':
          return encodeFunctionResult({ abi: TOKEN_ABI, functionName, result: token.decimals ?? 18 });
        case 'symbol':
          return encodeFunctionResult({ abi: TOKEN_ABI, functionName, result: token.symbol ?? 'TOKEN' });
        case 'supportsInterface':
          return encodeFunctionResult({ abi: TOKEN_ABI, functionName, result: false });
      }
    }
    let decoded;
    try {
      decoded = decodeFunctionData({ abi: [...ESCROW_ABI, ...POLICY_ABI, ...MULTICALL_ABI], data });
    } catch {
      throw new NotModelled();
    }
    switch (decoded.functionName) {
      case 'getJob': {
        const id = (decoded.args[0] as bigint).toString();
        const job = chain.jobs?.[id];
        return encodeFunctionResult({
          abi: ESCROW_ABI,
          functionName: 'getJob',
          result: {
            id: BigInt(id), client: job?.client ?? ZERO, provider: job?.provider ?? ZERO, evaluator: ZERO, description: job?.description ?? '', budget: job?.budget ?? 0n,
            expiredAt: BigInt(job?.expiredAt ?? 0), status: job ? STATUS.indexOf(job.status) : 0, hook: ZERO, submittedAt: BigInt(job?.submittedAt ?? 0), deliverable: job?.deliverable ?? `0x${'0'.repeat(64)}`,
          },
        });
      }
      case 'jobCounter':
        if (chain.jobCounter === undefined) break;
        return encodeFunctionResult({ abi: ESCROW_ABI, functionName: 'jobCounter', result: chain.jobCounter });
      case 'disputeWindow':
        if (chain.disputeWindow === undefined) break;
        return encodeFunctionResult({ abi: ESCROW_ABI, functionName: 'disputeWindow', result: BigInt(chain.disputeWindow) });
      case 'disputed':
        return encodeFunctionResult({ abi: POLICY_ABI, functionName: 'disputed', result: chain.jobs?.[(decoded.args[0] as bigint).toString()]?.disputed ?? false });
      case 'rejectVotes':
        return encodeFunctionResult({ abi: POLICY_ABI, functionName: 'rejectVotes', result: chain.jobs?.[(decoded.args[0] as bigint).toString()]?.rejectVotes ?? 0n });
      case 'disputeQuorumSnapshot':
        return encodeFunctionResult({ abi: POLICY_ABI, functionName: 'disputeQuorumSnapshot', result: chain.jobs?.[(decoded.args[0] as bigint).toString()]?.disputeQuorumSnapshot ?? 0n });
      case 'voteQuorum':
        return encodeFunctionResult({ abi: POLICY_ABI, functionName: 'voteQuorum', result: chain.disputeQuorum ?? 1 });
      case 'dispute': {
        const job = chain.jobs?.[(decoded.args[0] as bigint).toString()];
        if (job?.status !== 'SUBMITTED' || job.disputed || !job.submittedAt || chain.now >= job.submittedAt + (chain.disputeWindow ?? 0)) break;
        return '0x';
      }
      case 'getCurrentBlockTimestamp':
        return encodeFunctionResult({ abi: MULTICALL_ABI, functionName: 'getCurrentBlockTimestamp', result: BigInt(chain.now) });
      case 'aggregate3': {
        // Multicall3: each inner call answered on its own, a failure where this chain does not model it.
        const results = (decoded.args[0] as ReadonlyArray<{ target: `0x${string}`; allowFailure: boolean; callData: Hex }>).map((inner) => {
          try {
            return { success: true, returnData: call(inner.target, inner.callData) };
          } catch {
            if (!inner.allowFailure) throw new NotModelled();
            return { success: false, returnData: '0x' as Hex };
          }
        });
        return encodeFunctionResult({ abi: MULTICALL_ABI, functionName: 'aggregate3', result: results });
      }
    }
    throw new NotModelled();
  };

  const mined = new Set<string>();

  const answer = (method: string, params: unknown[]): unknown => {
    if (chain.accepts) {
      switch (method) {
        case 'eth_getCode':
          return '0x';
        case 'eth_getTransactionCount':
          return toHex(mined.size);
        case 'eth_estimateGas':
          return toHex(chain.accepts.gasEstimate);
        case 'eth_sendRawTransaction': {
          const serialized = params[0] as Hex;
          chain.accepts.take(serialized);
          mined.add(keccak256(serialized));
          return keccak256(serialized);
        }
        case 'eth_getTransactionReceipt':
          if (!mined.has(String(params[0]))) return null;
          return {
            transactionHash: params[0], transactionIndex: '0x0', blockHash: `0x${'11'.repeat(32)}`, blockNumber: '0x100', from: ZERO, to: ZERO, contractAddress: null,
            cumulativeGasUsed: '0x1', gasUsed: '0x1', effectiveGasPrice: '0x1', logs: [], logsBloom: `0x${'0'.repeat(512)}`, status: '0x1', type: '0x4',
          };
      }
    }
    switch (method) {
      case 'eth_chainId':
        return toHex(chain.chainId);
      case 'eth_blockNumber':
        return '0x100';
      case 'eth_getBlockByNumber':
      case 'eth_getBlockByHash':
        return {
          number: '0x100', hash: `0x${'11'.repeat(32)}`, parentHash: `0x${'22'.repeat(32)}`, timestamp: toHex(chain.now), nonce: '0x0000000000000000',
          gasLimit: '0x1c9c380', gasUsed: '0x0', baseFeePerGas: '0x0', miner: ZERO, difficulty: '0x0', totalDifficulty: '0x0', extraData: '0x', size: '0x0',
          logsBloom: `0x${'0'.repeat(512)}`, transactionsRoot: `0x${'0'.repeat(64)}`, stateRoot: `0x${'0'.repeat(64)}`, receiptsRoot: `0x${'0'.repeat(64)}`, sha3Uncles: `0x${'0'.repeat(64)}`, mixHash: `0x${'0'.repeat(64)}`,
          transactions: [], uncles: [],
        };
      case 'eth_getTransactionReceipt':
      case 'eth_getTransactionByHash':
        return null;
      case 'eth_getBalance':
        if (chain.native === undefined) break;
        return toHex(typeof chain.native === 'function' ? chain.native() : chain.native);
      case 'eth_gasPrice':
        if (chain.gasPrice === undefined) break;
        return toHex(chain.gasPrice);
      case 'eth_call': {
        const tx = params[0] as { to?: string; data?: Hex; input?: Hex };
        return call(tx.to ?? ZERO, tx.data ?? tx.input ?? '0x');
      }
    }
    throw new NotModelled();
  };
  const answerOn = (one: Page) => one.route(NODES, async (route) => {
    const host = new URL(route.request().url()).host;
    const body = route.request().postDataJSON() as { id: number; method: string; params?: unknown[] } | Array<{ id: number; method: string; params?: unknown[] }>;
    const one = (r: { id: number; method: string; params?: unknown[] }) => {
      asked.push(r.method);
      const tx = r.method === 'eth_call' ? (r.params?.[0] as { data?: Hex; input?: Hex } | undefined) : undefined;
      requests.push({ host, method: r.method, data: tx?.data ?? tx?.input });
      try {
        return { jsonrpc: '2.0', id: r.id, result: answer(r.method, r.params ?? []) };
      } catch (error) {
        if (error instanceof Reverted) return { jsonrpc: '2.0', id: r.id, error: { code: 3, message: 'execution reverted', data: '0x' } };
        return { jsonrpc: '2.0', id: r.id, error: { code: -32601, message: `${r.method} is not modelled by this test` } };
      }
    };
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(Array.isArray(body) ? body.map(one) : one(body)) });
  });
  await answerOn(page);
  return {
    asked: () => asked.slice(),
    requests: () => requests.slice(),
    /** The same chain for another window, so what one sends the other sees mined. */
    answerOn,
  };
}
