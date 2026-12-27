import 'server-only';

import { getQuestStore } from '@/lib/quest/store';
import { teamWalletSet } from '@/lib/team/server';

import { PROMOTION_SELLER, repeatBuyers, type RepeatBuyers } from './repeat-buyers';

/** Mainnet only: a hire paid in test money is not demand. */
const CHAIN_ID = 56;

/**
 * The report from Pokter's escrow index, or null while the index has not
 * reached the escrow's first job: until then a returning wallet would be
 * counted as new.
 */
export function readRepeatBuyers(now = Date.now()): RepeatBuyers | null {
  const store = getQuestStore();
  const cursor = store.cursor(CHAIN_ID);
  if (!cursor || cursor.firstJob > 1) return null;
  return repeatBuyers(store.deliveredHires(CHAIN_ID, PROMOTION_SELLER), { team: teamWalletSet(), now });
}
