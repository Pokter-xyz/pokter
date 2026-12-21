import 'server-only';

import { getAddress, parseUnits, type Address } from 'viem';

import { draftTokenFor } from '@/lib/board/drafts';
import { fundsVerdict } from '@/lib/board/hire-funds';
import type { HireDeps, HireStepOutcome } from '@/lib/board/hire-server';
import type { HireChoice } from '@/lib/board/hire-reply';
import { getBriefStore } from '@/lib/briefs/store';
import { AGENTIC_CHAIN_ID } from '@/lib/hire/agentic';
import { touchstone } from '@/lib/house/agents/touchstone';
import type { TokenContractRead } from '@/lib/house/token-contract';
import { HOUSE_MAINNET_AGENT_IDS } from '@/lib/house/wallets';
import { displaySymbol, offeredTokens, type HireTokenSet, type PaymentToken } from '@/lib/network/tokens';

import { tokenCheckBrief, tokenCheckKey, tokenLabel } from './token-check';

export interface TokenCheckDeps extends Pick<HireDeps, 'prepare' | 'next' | 'funds'> {
  store?: Pick<ReturnType<typeof getBriefStore>, 'boardHire' | 'startBoardHire' | 'setBoardHireCreate' | 'setBoardHireJob'>;
  /** Whether the address is an ERC-20 token on BNB Chain (`readMainnetToken`). Throws when the chain could not be read. */
  readToken: (address: Address) => Promise<TokenContractRead>;
  /** What the wallet holds of each dollar token the escrow takes, so the check is priced in one it can pay (`readStableBalances`). */
  stables?: (wallet: Address) => Promise<ReadonlyArray<{ token: PaymentToken; balance: bigint }>>;
  enabled?: HireTokenSet;
  now?: number;
}

/** What one fetch of `/check.txt` answers: the board hire's outcomes, plus the check it is for. */
export type TokenCheckOutcome = HireStepOutcome & { label?: string };

/* The board's create-wait: a create call handed out this recently and not yet on chain is waited for, not handed out again. */
const CREATE_WAIT_MS = 90_000;

/**
 * One step of a direct token check, for an Agentic Wallet in Binance AI Pro.
 *
 * The same machine as a board hire (`boardHireStep`), with Touchstone as
 * the agent and the token as the request: the token is read on chain
 * first, the price is Touchstone's in a dollar token the wallet can pay,
 * the wallet's funds are checked before any call goes out, the hire is
 * prepared once (a day), and every call after is read from the chain.
 */
export async function tokenCheckStep(wallet: Address, address: Address, options: { again?: boolean }, deps: TokenCheckDeps): Promise<TokenCheckOutcome> {
  const store = deps.store ?? getBriefStore();
  const now = deps.now ?? Date.now();
  const token = getAddress(address);

  let read: TokenContractRead;
  try {
    read = await deps.readToken(token);
  } catch {
    return { kind: 'refused', reason: 'BNB Chain could not be read just now, so Pokter could not check that this is a token. Try again in a minute. Nothing was sent.' };
  }
  if (!read.token) return { kind: 'refused', reason: `${token} is not a token Touchstone can check: ${read.reason}. Nothing was sent.` };
  const label = tokenLabel(token, read.symbol);

  const offered = offeredTokens(AGENTIC_CHAIN_ID, deps.enabled);
  const usdt = offered.find((t) => t.symbol === 'USDT');
  if (!usdt) return { kind: 'refused', reason: 'USDT is not offered for hiring on BNB Chain here, so Touchstone cannot be hired. Nothing was sent.' };
  const offeredSet = new Set(offered.map((t) => t.address.toLowerCase()));
  const holdings = deps.stables ? ((await deps.stables(wallet).catch(() => [])) ?? []).filter((h) => offeredSet.has(h.token.address.toLowerCase())) : [];
  const pay = draftTokenFor(usdt, holdings, touchstone.priceU);

  const key = tokenCheckKey(token, now);
  const choice: HireChoice = {
    bidId: key,
    requestId: key,
    requestTitle: `a safety check of ${label}`,
    agentName: touchstone.name,
    agentPath: `/agents/${AGENTIC_CHAIN_ID}/${HOUSE_MAINNET_AGENT_IDS.touchstone}`,
    price: `${touchstone.priceU} ${displaySymbol(pay)}`,
    deliverDays: 1,
    note: null,
    rating: '',
    evidence: null,
  };
  const funded = (jobId: string): TokenCheckOutcome => {
    store.setBoardHireJob(wallet, key, jobId, new Date(now).toISOString());
    return { kind: 'funded', choice, jobId, label };
  };

  let row = store.boardHire(wallet, key);
  if (row?.jobId) return { kind: 'funded', choice, jobId: row.jobId, label };

  /* Before any call: every call before funding succeeds on a balance of zero (`hire-funds.ts`). A read that fails is not a shortfall. */
  if (deps.funds) {
    const held = await deps.funds(wallet, pay.address).catch(() => null);
    if (held) {
      const verdict = fundsVerdict(held, { price: parseUnits(String(touchstone.priceU), pay.decimals), decimals: pay.decimals, symbol: displaySymbol(pay) });
      if (!verdict.ok) return { kind: 'short', choice, verdict, label };
    }
  }

  if (!row) {
    const prepared = await deps.prepare({
      chainId: AGENTIC_CHAIN_ID,
      tokenId: HOUSE_MAINNET_AGENT_IDS.touchstone,
      task: tokenCheckBrief(token, read.symbol),
      escrowChainId: AGENTIC_CHAIN_ID,
      maxBudget: touchstone.priceU,
      owner: wallet,
      paymentToken: pay.address,
    });
    if (!prepared.ok) return { kind: 'refused', reason: prepared.reason };
    store.startBoardHire(wallet, key, prepared.requestKey, new Date(now).toISOString());
    row = store.boardHire(wallet, key)!;
  }
  if (options.again) {
    store.setBoardHireCreate(wallet, key, null, null);
    row = { ...row, searchFrom: null, createGivenAt: null };
  }

  const answer = await deps.next({ requestKey: row.requestKey, wallet, searchFrom: row.searchFrom, deliverDays: 1 });
  if (!answer.ok) return { kind: 'refused', reason: answer.error };
  const { next } = answer;
  if (next.state === 'funded') return funded(next.jobId);
  if (next.state === 'stopped') return { kind: 'stopped', choice, reason: next.reason, lapsed: next.lapsed === true, label };
  if (next.step === 'create') {
    if (row.createGivenAt && now - Date.parse(row.createGivenAt) < CREATE_WAIT_MS) return { kind: 'waiting', choice, givenAt: row.createGivenAt, label };
    store.setBoardHireCreate(wallet, key, next.searchFrom ?? null, new Date(now).toISOString());
  }
  return { kind: 'call', choice, next, label };
}
