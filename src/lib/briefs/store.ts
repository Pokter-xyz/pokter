import 'server-only';

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

import { getAddress, type Hex } from 'viem';

import type { BoardDraft } from '@/lib/board/drafts';
import type { HouseCheck } from '@/lib/house/free-checks';
import type { HouseProposalAttempt } from '@/lib/house/proposals';
import { requestToken } from '@/lib/network/tokens';

import { amountToRaw, type Bid, type Brief, type BriefState } from './model';
import type { ProposalQuote } from './proposal-price';

const DB_PATH = process.env.BRIEF_DB_PATH ?? './data/briefs.db';

/**
 * Briefs and the bids on them.
 *
 * Its own file rather than a table in `jobs.db`, because a brief is not a
 * job: nothing is funded, no escrow exists, and the two have different
 * lifetimes. A brief that is never awarded should not have to be explained
 * away in a table whose every other row is money.
 */
class BriefStore {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS briefs (
        id TEXT PRIMARY KEY,
        poster TEXT NOT NULL,
        title TEXT NOT NULL,
        brief TEXT NOT NULL,
        acceptance TEXT NOT NULL,
        fail_signals TEXT NOT NULL,
        budget_u REAL NOT NULL,
        chain_id INTEGER NOT NULL,
        deliver_days INTEGER NOT NULL,
        signature TEXT NOT NULL,
        state TEXT NOT NULL DEFAULT 'open',
        posted_at TEXT NOT NULL,
        awarded_bid_id TEXT
      );
      CREATE TABLE IF NOT EXISTS bids (
        id TEXT PRIMARY KEY,
        brief_id TEXT NOT NULL,
        bidder TEXT NOT NULL,
        agent_chain_id INTEGER NOT NULL,
        agent_token_id TEXT NOT NULL,
        price_u REAL NOT NULL,
        deliver_days INTEGER NOT NULL,
        note TEXT NOT NULL,
        signature TEXT NOT NULL,
        placed_at TEXT NOT NULL,
        /* One standing offer per agent per brief: a second bid replaces the
           first rather than stacking, so a board cannot be filled by one
           bidder reposting. */
        UNIQUE (brief_id, agent_chain_id, agent_token_id)
      );
      CREATE INDEX IF NOT EXISTS bids_by_brief ON bids (brief_id);
    `);
    /* Added after the first requests were posted; theirs stay null, which reads as "open until awarded". */
    const columns = this.db.prepare('PRAGMA table_info(briefs)').all() as Array<{ name: string }>;
    if (!columns.some((c) => c.name === 'closes_at')) this.db.exec('ALTER TABLE briefs ADD COLUMN closes_at TEXT');
    if (!columns.some((c) => c.name === 'category')) this.db.exec('ALTER TABLE briefs ADD COLUMN category TEXT');
    /*
     * The money, added when requests could be priced in more than $U. Rows
     * from before keep NULL in both: their token is the chain's $U by
     * construction (the form offered nothing else), and their raw amount is
     * computed from the signed number at that token's decimals on read
     * (`legacyRaw`), never stored as a guess.
     */
    if (!columns.some((c) => c.name === 'payment_token')) this.db.exec('ALTER TABLE briefs ADD COLUMN payment_token TEXT');
    if (!columns.some((c) => c.name === 'budget_raw')) this.db.exec('ALTER TABLE briefs ADD COLUMN budget_raw TEXT');
    if (!columns.some((c) => c.name === 'target_builder')) this.db.exec('ALTER TABLE briefs ADD COLUMN target_builder TEXT');
    /* Its post on PokterBoard, once its poster made one with their Agent ID (`lib/board/requests.ts`). Null on every request that is not on the board. */
    if (!columns.some((c) => c.name === 'board_request_id')) this.db.exec('ALTER TABLE briefs ADD COLUMN board_request_id TEXT');
    if (!columns.some((c) => c.name === 'board_tx')) this.db.exec('ALTER TABLE briefs ADD COLUMN board_tx TEXT');
    if (!columns.some((c) => c.name === 'board_expires_at')) this.db.exec('ALTER TABLE briefs ADD COLUMN board_expires_at TEXT');
    if (!columns.some((c) => c.name === 'board_closed_tx')) this.db.exec('ALTER TABLE briefs ADD COLUMN board_closed_tx TEXT');
    /* 'board' for a request whose board post is its proof, made from a wallet that signs no plain message; null for a signed one. */
    if (!columns.some((c) => c.name === 'proof')) this.db.exec('ALTER TABLE briefs ADD COLUMN proof TEXT');
    /* The reference line of a request Pokter drafted and its poster posted on the board unchanged (`boardDraftMessage`); null on every other. */
    if (!columns.some((c) => c.name === 'board_ref')) this.db.exec('ALTER TABLE briefs ADD COLUMN board_ref TEXT');
    /*
     * Requests Pokter wrote for PokterBoard and is waiting to see posted
     * (`lib/board/drafts.ts`): a draft whose text names no poster, or one
     * prepared for a wallet. Found by the hash its post commits to when
     * the board's events are read, so the hash is unique and indexed.
     * Unused ones are deleted as new ones are written.
     */
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS board_drafts (
        id TEXT PRIMARY KEY,
        poster TEXT,
        ref TEXT UNIQUE,
        content TEXT NOT NULL,
        text TEXT NOT NULL,
        brief_hash TEXT NOT NULL UNIQUE,
        posted_at TEXT,
        board_expiry INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        request_id TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS board_drafts_by_poster ON board_drafts (poster, created_at);
      CREATE INDEX IF NOT EXISTS board_drafts_by_status ON board_drafts (status, created_at);
    `);
    const bidColumns = this.db.prepare('PRAGMA table_info(bids)').all() as Array<{ name: string }>;
    if (!bidColumns.some((c) => c.name === 'payment_token')) this.db.exec('ALTER TABLE bids ADD COLUMN payment_token TEXT');
    if (!bidColumns.some((c) => c.name === 'price_raw')) this.db.exec('ALTER TABLE bids ADD COLUMN price_raw TEXT');
    /*
     * The price each agent signed for each request, asked when its owner
     * proposes (`proposal-price.ts`). One row per request and agent, the
     * newest: a proposal is checked against the latest price the agent
     * signed, not any it ever signed.
     */
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS proposal_quotes (
        brief_id TEXT NOT NULL,
        agent_chain_id INTEGER NOT NULL,
        agent_token_id TEXT NOT NULL,
        price_raw TEXT NOT NULL,
        price_u REAL NOT NULL,
        currency TEXT NOT NULL,
        signer TEXT NOT NULL,
        negotiation_hash TEXT NOT NULL,
        quoted_at TEXT NOT NULL,
        expires_at TEXT,
        PRIMARY KEY (brief_id, agent_chain_id, agent_token_id)
      );
    `);
    /*
     * What each of Pokter's house agents last made of each request
     * (`lib/house/proposals.ts`), so a request it has answered or ruled out
     * is not looked at again, and one whose price could not be had is asked
     * about a few times, not every sweep.
     */
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS house_proposal_attempts (
        brief_id TEXT NOT NULL,
        agent TEXT NOT NULL,
        outcome TEXT NOT NULL,
        attempts INTEGER NOT NULL,
        reason TEXT NOT NULL,
        last_at TEXT NOT NULL,
        PRIMARY KEY (brief_id, agent)
      );
    `);
    /*
     * The free checks Pokter's house agents ran on requests posted on
     * PokterBoard (`lib/house/free-checks.ts`): the result exactly as the
     * agent returned it, or why there is none. Not a job and not a
     * delivery, so it lives here, beside the request it answers, and
     * nothing an agent's paid record is read from ever sees it.
     */
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS house_checks (
        brief_id TEXT NOT NULL,
        agent TEXT NOT NULL,
        poster TEXT NOT NULL,
        outcome TEXT NOT NULL,
        attempts INTEGER NOT NULL,
        reason TEXT NOT NULL,
        content TEXT,
        ran_at TEXT NOT NULL,
        PRIMARY KEY (brief_id, agent)
      );
      CREATE INDEX IF NOT EXISTS house_checks_by_day ON house_checks (outcome, ran_at);
    `);
    /*
     * Hires of a proposal made from Binance AI Pro (`/board/hire.txt`): one
     * row per wallet and proposal, holding the prepared hire's key and where
     * to find the job its create call made, because AI Pro carries nothing
     * from one fetch to the next. The chain decides every step; this only
     * says where to look.
     */
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS board_hires (
        wallet TEXT NOT NULL,
        bid_id TEXT NOT NULL,
        request_key TEXT NOT NULL,
        search_from TEXT,
        create_given_at TEXT,
        job_id TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (wallet, bid_id)
      );
    `);
  }

  private static toHouseCheck(row: Record<string, unknown>): HouseCheck {
    const outcome = row.outcome === 'checked' || row.outcome === 'unfit' ? row.outcome : 'failed';
    let content: HouseCheck['content'] = null;
    if (typeof row.content === 'string') {
      try {
        const parsed = JSON.parse(row.content) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) content = parsed as Record<string, unknown>;
      } catch {
        content = null;
      }
    }
    return {
      briefId: String(row.brief_id),
      agent: String(row.agent),
      poster: String(row.poster),
      outcome,
      attempts: Number(row.attempts),
      reason: String(row.reason),
      content: outcome === 'checked' ? content : null,
      ranAt: String(row.ran_at),
    };
  }

  /** What a house agent's free check made of a request, if it has looked. */
  houseCheck(briefId: string, agent: string): HouseCheck | null {
    const row = this.db.prepare('SELECT * FROM house_checks WHERE brief_id = ? AND agent = ?').get(briefId, agent);
    return row ? BriefStore.toHouseCheck(row as Record<string, unknown>) : null;
  }

  /** The free check published on a request, by whichever house agent ran it; null when none has. */
  houseCheckPublished(briefId: string): HouseCheck | null {
    const row = this.db.prepare("SELECT * FROM house_checks WHERE brief_id = ? AND outcome = 'checked' ORDER BY ran_at ASC LIMIT 1").get(briefId);
    const check = row ? BriefStore.toHouseCheck(row as Record<string, unknown>) : null;
    /* One whose stored content cannot be read is not shown as a result. */
    return check?.content ? check : null;
  }

  /** How many free checks were published from `from` up to `to` (ISO instants), by every poster or by one. */
  houseChecksPublishedBetween(from: string, to: string, poster?: string): number {
    const row = (
      poster === undefined
        ? this.db.prepare("SELECT COUNT(*) AS n FROM house_checks WHERE outcome = 'checked' AND ran_at >= ? AND ran_at < ?").get(from, to)
        : this.db.prepare("SELECT COUNT(*) AS n FROM house_checks WHERE outcome = 'checked' AND ran_at >= ? AND ran_at < ? AND poster = ?").get(from, to, poster.toLowerCase())
    ) as { n: number };
    return Number(row.n);
  }

  /**
   * One more try of a free check, with how it ended. Only a failed try is
   * ever replaced: a published check stays as it was published, and a
   * request the agent cannot check stays ruled out.
   */
  recordHouseCheck(entry: Omit<HouseCheck, 'attempts'>): boolean {
    return (
      this.db
        .prepare(
          `INSERT INTO house_checks (brief_id, agent, poster, outcome, attempts, reason, content, ran_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)
           ON CONFLICT (brief_id, agent) DO UPDATE SET
             outcome = excluded.outcome, attempts = house_checks.attempts + 1, reason = excluded.reason, content = excluded.content, ran_at = excluded.ran_at
           WHERE house_checks.outcome = 'failed'`,
        )
        .run(
          entry.briefId,
          entry.agent,
          entry.poster.toLowerCase(),
          entry.outcome,
          entry.reason.slice(0, 500),
          entry.outcome === 'checked' && entry.content ? JSON.stringify(entry.content) : null,
          entry.ranAt,
        ).changes > 0
    );
  }

  houseProposalAttempt(briefId: string, agent: string): HouseProposalAttempt | null {
    const row = this.db.prepare('SELECT outcome, attempts, reason, last_at FROM house_proposal_attempts WHERE brief_id = ? AND agent = ?').get(briefId, agent) as
      | { outcome: string; attempts: number; reason: string; last_at: string }
      | undefined;
    if (!row) return null;
    const outcome = row.outcome === 'placed' || row.outcome === 'skipped' ? row.outcome : 'deferred';
    return { outcome, attempts: Number(row.attempts), reason: row.reason, lastAt: row.last_at };
  }

  /** One more try, with how it ended. */
  recordHouseProposalAttempt(briefId: string, agent: string, outcome: HouseProposalAttempt['outcome'], reason: string, at: string): void {
    this.db
      .prepare(
        `INSERT INTO house_proposal_attempts (brief_id, agent, outcome, attempts, reason, last_at) VALUES (?, ?, ?, 1, ?, ?)
         ON CONFLICT (brief_id, agent) DO UPDATE SET
           outcome = excluded.outcome, attempts = house_proposal_attempts.attempts + 1, reason = excluded.reason, last_at = excluded.last_at`,
      )
      .run(briefId, agent, outcome, reason.slice(0, 500), at);
  }

  recordProposalQuote(quote: ProposalQuote): void {
    this.db
      .prepare(
        `INSERT INTO proposal_quotes (brief_id, agent_chain_id, agent_token_id, price_raw, price_u, currency, signer, negotiation_hash, quoted_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (brief_id, agent_chain_id, agent_token_id) DO UPDATE SET
           price_raw = excluded.price_raw, price_u = excluded.price_u, currency = excluded.currency, signer = excluded.signer,
           negotiation_hash = excluded.negotiation_hash, quoted_at = excluded.quoted_at, expires_at = excluded.expires_at`,
      )
      .run(quote.briefId, quote.agentChainId, quote.agentTokenId, quote.priceRaw, quote.priceU, quote.currency, quote.signer, quote.negotiationHash, quote.quotedAt, quote.expiresAt);
  }

  proposalQuote(briefId: string, agentChainId: number, agentTokenId: string): ProposalQuote | null {
    const row = this.db
      .prepare('SELECT * FROM proposal_quotes WHERE brief_id = ? AND agent_chain_id = ? AND agent_token_id = ?')
      .get(briefId, agentChainId, agentTokenId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      briefId: String(row.brief_id),
      agentChainId: Number(row.agent_chain_id),
      agentTokenId: String(row.agent_token_id),
      priceRaw: String(row.price_raw),
      priceU: Number(row.price_u),
      currency: String(row.currency),
      signer: String(row.signer),
      negotiationHash: String(row.negotiation_hash),
      quotedAt: String(row.quoted_at),
      expiresAt: row.expires_at === null ? null : String(row.expires_at),
    };
  }

  /*
   * A bid is read with its request's chain and token, because a bid row
   * written before bids carried a token has only the number it signed: its
   * raw amount is that number at its request's token's decimals.
   */
  private static readonly BID_COLUMNS = 'bids.*, briefs.chain_id AS brief_chain_id, briefs.payment_token AS brief_payment_token';
  private static readonly BID_FROM = 'bids LEFT JOIN briefs ON briefs.id = bids.brief_id';

  /**
   * The raw amount of a row stored before amounts were, from the number it
   * signed. '0' only if that number cannot be written in the token's
   * decimals, which the range those rows were validated against rules out;
   * it fits no budget rather than inventing one.
   */
  private static legacyRaw(amount: number, chainId: number | null, paymentToken: string | null): string {
    const token = chainId === null ? null : requestToken(chainId, paymentToken);
    if (!token) return '0';
    return amountToRaw(amount, token.decimals)?.toString() ?? '0';
  }

  private static toBrief(row: Record<string, unknown>): Brief {
    return {
      id: row.id as string,
      poster: row.poster as Brief['poster'],
      title: row.title as string,
      brief: row.brief as string,
      acceptance: JSON.parse(row.acceptance as string) as string[],
      failSignals: JSON.parse(row.fail_signals as string) as string[],
      budgetU: row.budget_u as number,
      paymentToken: (row.payment_token as Brief['paymentToken']) ?? null,
      budgetRaw:
        (row.budget_raw as string | null) ??
        BriefStore.legacyRaw(row.budget_u as number, row.chain_id as number, (row.payment_token as string | null) ?? null),
      chainId: row.chain_id as number,
      deliverDays: row.deliver_days as number,
      signature: row.signature as Brief['signature'],
      proof: row.proof === 'board' ? 'board' : 'signature',
      state: row.state as BriefState,
      postedAt: row.posted_at as string,
      awardedBidId: (row.awarded_bid_id as string | null) ?? null,
      closesAt: (row.closes_at as string | null) ?? null,
      category: (row.category as Brief['category']) ?? null,
      targetBuilder: (row.target_builder as Brief['targetBuilder']) ?? null,
      board: row.board_tx
        ? {
            requestId: row.board_request_id as string,
            tx: row.board_tx as Hex,
            expiresAt: row.board_expires_at as string,
            closedTx: (row.board_closed_tx as Hex | null) ?? null,
          }
        : null,
      boardRef: (row.board_ref as string | null) ?? null,
    };
  }

  private static toBoardDraft(row: Record<string, unknown>): BoardDraft {
    return {
      id: row.id as string,
      poster: row.poster ? getAddress(row.poster as string) : null,
      ref: (row.ref as string | null) ?? null,
      content: JSON.parse(row.content as string) as BoardDraft['content'],
      text: row.text as string,
      briefHash: row.brief_hash as Hex,
      postedAt: (row.posted_at as string | null) ?? null,
      boardExpiry: Number(row.board_expiry),
      createdAt: row.created_at as string,
      status: row.status === 'posted' ? 'posted' : 'open',
      requestId: row.request_id as string,
    };
  }

  private static toBid(row: Record<string, unknown>): Bid {
    return {
      id: row.id as string,
      briefId: row.brief_id as string,
      bidder: row.bidder as Bid['bidder'],
      agentChainId: row.agent_chain_id as number,
      agentTokenId: row.agent_token_id as string,
      priceU: row.price_u as number,
      paymentToken: (row.payment_token as Bid['paymentToken']) ?? null,
      priceRaw:
        (row.price_raw as string | null) ??
        BriefStore.legacyRaw(
          row.price_u as number,
          (row.brief_chain_id as number | null) ?? null,
          (row.payment_token as string | null) ?? (row.brief_payment_token as string | null) ?? null,
        ),
      deliverDays: row.deliver_days as number,
      note: row.note as string,
      signature: row.signature as Bid['signature'],
      placedAt: row.placed_at as string,
    };
  }

  /**
   * Store a new request. One posted on PokterBoard as its proof arrives with
   * its board post already checked, and is stored with it in the same row,
   * so it is never readable without the transaction that shows its poster
   * agreed to it.
   */
  add(brief: Brief): void {
    if (brief.proof === 'board' && !brief.board) throw new Error('A request proven by its board post needs the post.');
    this.db
      .prepare(
        `INSERT INTO briefs (id, poster, title, brief, acceptance, fail_signals, budget_u, chain_id, deliver_days, signature, state, posted_at, awarded_bid_id, closes_at, category, payment_token, budget_raw, target_builder, proof, board_request_id, board_tx, board_expires_at, board_ref)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        brief.id,
        brief.poster.toLowerCase(),
        brief.title,
        brief.brief,
        JSON.stringify(brief.acceptance),
        JSON.stringify(brief.failSignals),
        brief.budgetU,
        brief.chainId,
        brief.deliverDays,
        brief.signature,
        brief.state,
        brief.postedAt,
        brief.closesAt ?? null,
        brief.category ?? null,
        brief.paymentToken ?? null,
        brief.budgetRaw,
        brief.targetBuilder?.toLowerCase() ?? null,
        brief.proof === 'board' ? 'board' : null,
        brief.board?.requestId ?? null,
        brief.board?.tx ?? null,
        brief.board?.expiresAt ?? null,
        brief.boardRef ?? null,
      );
  }

  all(state?: BriefState): Brief[] {
    const rows = state
      ? this.db.prepare('SELECT * FROM briefs WHERE state = ? ORDER BY posted_at DESC').all(state)
      : this.db.prepare('SELECT * FROM briefs ORDER BY posted_at DESC').all();
    return (rows as Record<string, unknown>[]).map(BriefStore.toBrief);
  }

  get(id: string): Brief | null {
    const row = this.db.prepare('SELECT * FROM briefs WHERE id = ?').get(id);
    return row ? BriefStore.toBrief(row as Record<string, unknown>) : null;
  }

  placeBid(bid: Bid): void {
    this.db
      .prepare(
        `INSERT INTO bids (id, brief_id, bidder, agent_chain_id, agent_token_id, price_u, deliver_days, note, signature, placed_at, payment_token, price_raw)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (brief_id, agent_chain_id, agent_token_id) DO UPDATE SET
           id = excluded.id, bidder = excluded.bidder, price_u = excluded.price_u,
           payment_token = excluded.payment_token, price_raw = excluded.price_raw,
           deliver_days = excluded.deliver_days, note = excluded.note,
           signature = excluded.signature, placed_at = excluded.placed_at`,
      )
      .run(
        bid.id,
        bid.briefId,
        bid.bidder.toLowerCase(),
        bid.agentChainId,
        bid.agentTokenId,
        bid.priceU,
        bid.deliverDays,
        bid.note,
        bid.signature,
        bid.placedAt,
        bid.paymentToken ?? null,
        bid.priceRaw,
      );
  }

  bidsFor(briefId: string): Bid[] {
    /* Cheapest first. Every bid on one request is in that request's token, so the order is a price order. */
    const rows = this.db.prepare(`SELECT ${BriefStore.BID_COLUMNS} FROM ${BriefStore.BID_FROM} WHERE bids.brief_id = ? ORDER BY bids.price_u ASC, bids.placed_at ASC`).all(briefId);
    return (rows as Record<string, unknown>[]).map(BriefStore.toBid);
  }

  /** Requests one wallet posted, newest first: the Hiring view's "My requests". */
  byPoster(poster: string): Brief[] {
    const rows = this.db.prepare('SELECT * FROM briefs WHERE poster = ? ORDER BY posted_at DESC').all(poster.toLowerCase());
    return (rows as Record<string, unknown>[]).map(BriefStore.toBrief);
  }

  /** Directed requests addressed to this builder wallet, including expired and responded work. */
  byTarget(builder: string): Brief[] {
    const rows = this.db.prepare('SELECT * FROM briefs WHERE lower(target_builder) = ? ORDER BY posted_at DESC').all(builder.toLowerCase());
    return (rows as Record<string, unknown>[]).map(BriefStore.toBrief);
  }

  /** Bids one wallet signed, newest first: the Building view's "My proposals". */
  bidsBy(bidder: string): Bid[] {
    const rows = this.db.prepare(`SELECT ${BriefStore.BID_COLUMNS} FROM ${BriefStore.BID_FROM} WHERE bids.bidder = ? ORDER BY bids.placed_at DESC`).all(bidder.toLowerCase());
    return (rows as Record<string, unknown>[]).map(BriefStore.toBid);
  }

  /** The standing proposal for one agent on one request, if any. */
  bidFor(briefId: string, agentChainId: number, agentTokenId: string): Bid | null {
    const row = this.db
      .prepare(`SELECT ${BriefStore.BID_COLUMNS} FROM ${BriefStore.BID_FROM} WHERE bids.brief_id = ? AND bids.agent_chain_id = ? AND bids.agent_token_id = ?`)
      .get(briefId, agentChainId, agentTokenId);
    return row ? BriefStore.toBid(row as Record<string, unknown>) : null;
  }

  bid(id: string): Bid | null {
    const row = this.db.prepare(`SELECT ${BriefStore.BID_COLUMNS} FROM ${BriefStore.BID_FROM} WHERE bids.id = ?`).get(id);
    return row ? BriefStore.toBid(row as Record<string, unknown>) : null;
  }

  award(briefId: string, bidId: string): void {
    this.db.prepare("UPDATE briefs SET state = 'awarded', awarded_bid_id = ? WHERE id = ? AND state = 'open'").run(bidId, briefId);
  }

  /**
   * The poster changed their mind: back to open, with no proposal chosen.
   * Only from the choice it undoes, so a second change cannot land on a
   * request that has since been chosen again, withdrawn or hired.
   */
  reopen(briefId: string, bidId: string): boolean {
    return this.db.prepare("UPDATE briefs SET state = 'open', awarded_bid_id = NULL WHERE id = ? AND state = 'awarded' AND awarded_bid_id = ?").run(briefId, bidId).changes > 0;
  }

  /** Withdrawn by its poster. Only an open request: an awarded one has a builder waiting on it. */
  withdraw(briefId: string): boolean {
    return this.db.prepare("UPDATE briefs SET state = 'cancelled' WHERE id = ? AND state = 'open'").run(briefId).changes > 0;
  }

  /**
   * The request's post on PokterBoard, once Pokter has checked the
   * transaction. Only the first is kept: a poster can post the same text on
   * the board twice, and the request links to the post it was shown with.
   */
  recordBoardPost(briefId: string, post: { requestId: string; tx: Hex; expiresAt: string }): boolean {
    return (
      this.db
        .prepare('UPDATE briefs SET board_request_id = ?, board_tx = ?, board_expires_at = ? WHERE id = ? AND board_tx IS NULL')
        .run(post.requestId, post.tx, post.expiresAt, briefId).changes > 0
    );
  }

  /** The poster closed the request's post on PokterBoard. Only a post that stands, once. */
  recordBoardClose(briefId: string, tx: Hex): boolean {
    return this.db.prepare('UPDATE briefs SET board_closed_tx = ? WHERE id = ? AND board_tx IS NOT NULL AND board_closed_tx IS NULL').run(tx, briefId).changes > 0;
  }

  /**
   * Keep a request Pokter wrote for the board until it is posted. Unused
   * ones past their lifetime and its grace are deleted first, so the
   * table holds only what can still be posted. Throws on a hash or a
   * reference already kept, which the caller writes again.
   */
  addBoardDraft(draft: BoardDraft, prunedBefore: string): void {
    this.db.prepare("DELETE FROM board_drafts WHERE status = 'open' AND created_at < ?").run(prunedBefore);
    this.db
      .prepare(
        `INSERT INTO board_drafts (id, poster, ref, content, text, brief_hash, posted_at, board_expiry, created_at, status, request_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        draft.id,
        draft.poster?.toLowerCase() ?? null,
        draft.ref,
        JSON.stringify(draft.content),
        draft.text,
        draft.briefHash.toLowerCase(),
        draft.postedAt,
        draft.boardExpiry,
        draft.createdAt,
        draft.status,
        draft.requestId,
      );
  }

  boardDraft(id: string): BoardDraft | null {
    const row = this.db.prepare('SELECT * FROM board_drafts WHERE id = ?').get(id);
    return row ? BriefStore.toBoardDraft(row as Record<string, unknown>) : null;
  }

  /** The unposted drafts among these board hashes: what a scan of the board's events looks up. */
  openBoardDraftsByHash(hashes: readonly string[]): BoardDraft[] {
    const unique = [...new Set(hashes.map((h) => h.toLowerCase()))];
    if (unique.length === 0) return [];
    const rows = this.db.prepare(`SELECT * FROM board_drafts WHERE status = 'open' AND brief_hash IN (${unique.map(() => '?').join(', ')})`).all(...unique);
    return (rows as Record<string, unknown>[]).map(BriefStore.toBoardDraft);
  }

  /** Every draft and prepared request since a time, newest first: what kinds and tokens were handed out lately. */
  recentBoardDrafts(since: string, limit = 1000): BoardDraft[] {
    const rows = this.db.prepare('SELECT * FROM board_drafts WHERE created_at >= ? ORDER BY created_at DESC LIMIT ?').all(since, limit);
    return (rows as Record<string, unknown>[]).map(BriefStore.toBoardDraft);
  }

  /** The newest request prepared for this wallet since a time, posted or not. */
  latestBoardDraftFor(poster: string, since: string): BoardDraft | null {
    const row = this.db.prepare('SELECT * FROM board_drafts WHERE poster = ? AND created_at >= ? ORDER BY created_at DESC LIMIT 1').get(poster.toLowerCase(), since);
    return row ? BriefStore.toBoardDraft(row as Record<string, unknown>) : null;
  }

  /** The draft's post was seen and its request published. Once: false when it already was. */
  markBoardDraftPosted(id: string): boolean {
    return this.db.prepare("UPDATE board_drafts SET status = 'posted' WHERE id = ? AND status = 'open'").run(id).changes > 0;
  }

  /** Each wallet that posted a request, and when it first did. For the operator's counts only. */
  posters(): Array<{ wallet: string; firstAt: string }> {
    return this.db.prepare('SELECT poster AS wallet, MIN(posted_at) AS firstAt FROM briefs GROUP BY poster').all() as Array<{ wallet: string; firstAt: string }>;
  }

  /** Each wallet that bid on a request, and when it first did. */
  bidders(): Array<{ wallet: string; firstAt: string }> {
    return this.db.prepare('SELECT bidder AS wallet, MIN(placed_at) AS firstAt FROM bids GROUP BY bidder').all() as Array<{ wallet: string; firstAt: string }>;
  }

  countOpen(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS n FROM briefs WHERE state = 'open'").get() as { n: number };
    return row.n;
  }

  /** Where a hire of one proposal from Binance AI Pro has got to (`lib/board/hire-server.ts`). */
  boardHire(wallet: string, bidId: string): BoardHire | null {
    const row = this.db.prepare('SELECT * FROM board_hires WHERE wallet = ? AND bid_id = ?').get(wallet.toLowerCase(), bidId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      wallet: String(row.wallet),
      bidId: String(row.bid_id),
      requestKey: String(row.request_key),
      searchFrom: row.search_from === null ? null : String(row.search_from),
      createGivenAt: row.create_given_at === null ? null : String(row.create_given_at),
      jobId: row.job_id === null ? null : String(row.job_id),
      updatedAt: String(row.updated_at),
    };
  }

  /** The hire prepared for this wallet and proposal. A second one for the same pair keeps the first's key. */
  startBoardHire(wallet: string, bidId: string, requestKey: string, at: string): void {
    this.db
      .prepare('INSERT INTO board_hires (wallet, bid_id, request_key, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(wallet, bid_id) DO NOTHING')
      .run(wallet.toLowerCase(), bidId, requestKey, at);
  }

  /** The call that creates the job was handed out: where on the escrow to look for the job, and when. Null both to start the job again. */
  setBoardHireCreate(wallet: string, bidId: string, searchFrom: string | null, at: string | null): void {
    this.db
      .prepare('UPDATE board_hires SET search_from = ?, create_given_at = ?, updated_at = ? WHERE wallet = ? AND bid_id = ?')
      .run(searchFrom, at, at ?? new Date().toISOString(), wallet.toLowerCase(), bidId);
  }

  /** The job the hire became, once the chain showed it funded. */
  setBoardHireJob(wallet: string, bidId: string, jobId: string, at: string): void {
    this.db.prepare('UPDATE board_hires SET job_id = ?, updated_at = ? WHERE wallet = ? AND bid_id = ?').run(jobId, at, wallet.toLowerCase(), bidId);
  }
}

/** A hire of a proposal from a wallet driven through Binance AI Pro, kept between the calls it makes. */
export interface BoardHire {
  wallet: string;
  bidId: string;
  /** The prepared hire (`prepare_hire`'s key), whose terms every call is built from. */
  requestKey: string;
  /** The first job id the created job can have, from when its call was handed out. */
  searchFrom: string | null;
  createGivenAt: string | null;
  jobId: string | null;
  updatedAt: string;
}

let store: BriefStore | null = null;
export function getBriefStore(): BriefStore {
  store ??= new BriefStore(DB_PATH);
  return store;
}
