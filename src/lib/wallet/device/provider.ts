import { hexToBigInt, keccak256, numberToHex, type Address, type Hex, type PublicClient, type TransactionReceipt } from 'viem';
import type { PrivateKeyAccount } from 'viem/accounts';

import type { SignRequest } from './approvals';
import { batchStanding, DELEGATED_CODE, DELEGATION_GAS, DELEGATOR, encodeBatch, type BatchCall } from './batch';
import type { KnownContracts } from './describe';
import { DeviceWalletError, whyNotSent } from './errors';
import { spendOfCalls, spendOfTyped, type SpendingLimits } from './spending';

/*
 * The device wallet as an EIP-1193 provider, so hiring, requests, reviews
 * and refunds use it exactly as they use a browser wallet.
 *
 * It holds no key. Every signature goes through `ask`, which shows the
 * request, opens the passkey and hands over the account for that one
 * signature.
 */
export interface DeviceProviderOptions {
  address: () => Address | null;
  ask: <T>(request: SignRequest, sign: (account: PrivateKeyAccount) => Promise<T>) => Promise<T>;
  client: (chainId: number) => PublicClient;
  /** The token of the job these calls pay for, read from the escrow; null when they pay for none, or it could not be read. */
  jobToken: (chainId: number, calls: readonly BatchCall[]) => Promise<Address | null>;
  /** The networks it works on, the first being where it starts. */
  chains: readonly number[];
  contracts: (chainId: number) => KnownContracts;
  limits: SpendingLimits;
  /** Told the transaction's hash just before the network is handed it, which is the last moment it can be said nothing was sent. */
  onSending?: (hash: Hex) => void;
}

type Wire = { to?: Address; data?: Hex; value?: Hex };
type Listener = (value: never) => void;

const MAX_CALLS = 10;
/** 30% over the network's estimate, as for every other wallet (`wallet/gas.ts`). */
const withHeadroom = (gas: bigint) => (gas * 13n + 9n) / 10n;

export function createDeviceProvider(options: DeviceProviderOptions) {
  let chainId = options.chains[0];
  const listeners = new Map<string, Set<Listener>>();
  const emit = (event: string, value: unknown) => listeners.get(event)?.forEach((listener) => listener(value as never));

  function owner(claimed?: unknown): Address {
    const address = options.address();
    if (!address) throw new DeviceWalletError('This passkey wallet is not open in this browser. Connect it again.');
    if (typeof claimed === 'string' && claimed.toLowerCase() !== address.toLowerCase()) throw new DeviceWalletError('That request is for a different wallet. Nothing was signed.');
    return address;
  }

  function readCalls(list: readonly Wire[]): BatchCall[] {
    if (list.length < 1 || list.length > MAX_CALLS) throw new DeviceWalletError(`A request holds between 1 and ${MAX_CALLS} calls.`);
    return list.map(({ to, data, value }) => {
      if (!to) throw new DeviceWalletError('This wallet does not deploy contracts.', 4200);
      return { to, data: data ?? '0x', value: value ? hexToBigInt(value) : 0n };
    });
  }

  /**
   * Priced, shown, signed and sent as one transaction. Several calls go as
   * one batch from the address to itself. The nonce is read after approval,
   * so time spent reading the sheet cannot make it stale. Whatever fails
   * before the network is handed the transaction says that nothing was sent.
   */
  async function send(calls: BatchCall[], gasAsked?: bigint): Promise<Hex> {
    let handedOver = false;
    try {
      return await priceAskAndSend(calls, gasAsked, () => { handedOver = true; });
    } catch (error) {
      throw handedOver ? error : whyNotSent(error);
    }
  }

  async function priceAskAndSend(calls: BatchCall[], gasAsked: bigint | undefined, handingOver: () => void): Promise<Hex> {
    const from = owner();
    const on = chainId;
    const read = options.client(on);
    const batch = calls.length > 1;
    const standing = batch ? batchStanding(await read.getCode({ address: from })) : 'ready';
    if (standing === 'other-code') throw new DeviceWalletError('This address already runs other wallet code, so its steps are sent one at a time.');
    const delegates = standing === 'needs-delegation';
    const tx = batch ? { to: from, data: encodeBatch(calls), value: 0n } : calls[0];
    const estimate = () => read.estimateGas({ account: from, ...tx, ...(delegates ? { stateOverride: [{ address: from, code: DELEGATED_CODE }] } : {}) });
    const [gas, gasPrice, balanceWei, jobToken] = await Promise.all([
      gasAsked ?? estimate().then((used) => withHeadroom(used + (delegates ? DELEGATION_GAS : 0n))),
      read.getGasPrice(),
      read.getBalance({ address: from }),
      options.jobToken(on, calls),
    ]);
    const feeWei = gas * gasPrice;
    const spend = spendOfCalls({ calls, chainId: on, at: options.contracts(on), jobToken, wallet: from, feeWei });
    options.limits.check(from, on, spend);
    const request: SignRequest = { kind: 'calls', chainId: on, calls, feeWei, balanceWei, jobToken };
    return options.ask(request, async (account) => {
      /* A batch names the next job number. If somebody took it while the sheet was up, stop here, before a fee is spent. */
      if (batch) await estimate().catch(() => { throw new DeviceWalletError('Something changed on chain while this was waiting, so it was not sent. Nothing moved. Try again.'); });
      const nonce = await read.getTransactionCount({ address: from, blockTag: 'pending' });
      options.limits.count(from, on, spend);
      const base = { chainId: on, nonce, gas, maxFeePerGas: gasPrice, maxPriorityFeePerGas: gasPrice, ...tx };
      const signed = delegates
        /* The address names the delegator in its own transaction, which has already used `nonce` by the time this is read. */
        ? await account.signTransaction({ ...base, type: 'eip7702', authorizationList: [await account.signAuthorization({ contractAddress: DELEGATOR, chainId: on, nonce: nonce + 1 })] })
        : await account.signTransaction({ ...base, type: 'eip1559' });
      handingOver();
      options.onSending?.(keccak256(signed));
      return broadcast(read, signed);
    });
  }

  async function capabilities() {
    const from = owner();
    const said = await Promise.all(options.chains.map(async (id) => {
      const standing = await options.client(id).getCode({ address: from }).then(batchStanding).catch(() => 'other-code' as const);
      return [numberToHex(id), { atomic: { status: standing === 'other-code' ? 'unsupported' : 'supported' } }] as const;
    }));
    return Object.fromEntries(said);
  }

  /** EIP-5792. The id is the transaction's hash, so a batch can still be followed after a reload. */
  async function sendCalls(request: { from?: string; chainId?: Hex; calls?: Wire[] }): Promise<{ id: Hex }> {
    owner(request?.from);
    if (request.chainId && Number(request.chainId) !== chainId) throw new DeviceWalletError('This wallet is on another network. Switch it first.');
    return { id: await send(readCalls(request.calls ?? [])) };
  }

  async function callsStatus(id: Hex) {
    const receipt = await options.client(chainId).getTransactionReceipt({ hash: id }).catch(() => null);
    return { version: '2.0.0', id, chainId: numberToHex(chainId), atomic: true, status: !receipt ? 100 : receipt.status === 'success' ? 200 : 500, receipts: receipt ? [wireReceipt(receipt)] : [] };
  }

  function switchTo(wanted: unknown): null {
    const target = Number((wanted as { chainId?: Hex } | undefined)?.chainId);
    if (!options.chains.includes(target)) throw new DeviceWalletError('This passkey wallet works on BNB Testnet only for now. Use a browser or phone wallet for BNB Chain.', 4902);
    if (target !== chainId) {
      chainId = target;
      emit('chainChanged', numberToHex(chainId));
    }
    return null;
  }

  async function signTyped(claimed: unknown, given: unknown): Promise<Hex> {
    const from = owner(claimed);
    const typed = (typeof given === 'string' ? JSON.parse(given) : given) as Record<string, unknown> & { domain?: { chainId?: number | string } };
    const forChain = typed.domain?.chainId;
    if (forChain !== undefined && !options.chains.includes(Number(forChain))) throw new DeviceWalletError('That signature is for a network this passkey wallet does not work on. Nothing was signed.');
    const on = Number(forChain ?? chainId);
    const spend = spendOfTyped(typed, on);
    options.limits.check(from, on, spend);
    return options.ask({ kind: 'typed-data', chainId, typed }, (account) => {
      options.limits.count(from, on, spend);
      /* viem works out the domain's type itself and refuses to be told it. */
      const types = Object.fromEntries(Object.entries((typed.types ?? {}) as Record<string, unknown>).filter(([name]) => name !== 'EIP712Domain'));
      return account.signTypedData({ ...typed, types } as never);
    });
  }

  async function request({ method, params }: { method: string; params?: unknown }): Promise<unknown> {
    const given = Array.isArray(params) ? params : [];
    switch (method) {
      case 'eth_accounts':
      case 'eth_requestAccounts': {
        const address = options.address();
        return address ? [address] : [];
      }
      case 'eth_chainId':
        return numberToHex(chainId);
      case 'net_version':
        return String(chainId);
      case 'wallet_switchEthereumChain':
        return switchTo(given[0]);
      case 'wallet_getCapabilities':
        return capabilities();
      case 'wallet_sendCalls':
        return sendCalls(given[0] as Parameters<typeof sendCalls>[0]);
      case 'wallet_getCallsStatus':
        return callsStatus(given[0] as Hex);
      case 'eth_sendTransaction': {
        const tx = given[0] as Wire & { from?: string; gas?: Hex };
        owner(tx.from);
        return send(readCalls([tx]), tx.gas ? hexToBigInt(tx.gas) : undefined);
      }
      case 'personal_sign': {
        const [message, claimed] = given as [Hex, string];
        owner(claimed);
        return options.ask({ kind: 'message', chainId, message }, (account) => account.signMessage({ message: { raw: message } }));
      }
      case 'eth_signTypedData_v4':
        return signTyped(given[0], given[1]);
      default:
        if (READS.has(method)) return options.client(chainId).request({ method, params: given } as never);
        throw new DeviceWalletError(`This passkey wallet does not support ${method}.`, 4200);
    }
  }

  return {
    /** Tells the hire path this is Pokter's own wallet, which batches a hire in any token (`external.ts`). */
    ownWallet: true as const,
    request,
    on: (event: string, listener: Listener) => void listeners.set(event, (listeners.get(event) ?? new Set<Listener>()).add(listener)),
    removeListener: (event: string, listener: Listener) => void listeners.get(event)?.delete(listener),
  };
}

export type DeviceProvider = ReturnType<typeof createDeviceProvider>;

const READS = new Set(['eth_blockNumber', 'eth_call', 'eth_estimateGas', 'eth_gasPrice', 'eth_getBalance', 'eth_getCode', 'eth_getTransactionByHash', 'eth_getTransactionCount', 'eth_getTransactionReceipt']);

/**
 * Sends a signed transaction. A node can refuse one another node already
 * took ("already known"), so a refusal is believed only when the network
 * does not know the transaction: signing again could pay twice.
 */
async function broadcast(read: PublicClient, signed: Hex): Promise<Hex> {
  const hash = keccak256(signed);
  try {
    return await read.sendRawTransaction({ serializedTransaction: signed });
  } catch (error) {
    if (await read.getTransaction({ hash }).then(() => true).catch(() => false)) return hash;
    throw error;
  }
}

function wireReceipt(receipt: TransactionReceipt) {
  return {
    transactionHash: receipt.transactionHash,
    blockHash: receipt.blockHash,
    blockNumber: numberToHex(receipt.blockNumber),
    gasUsed: numberToHex(receipt.gasUsed),
    status: receipt.status === 'success' ? '0x1' : '0x0',
    logs: receipt.logs.map(({ address, data, topics }) => ({ address, data, topics })),
  };
}
