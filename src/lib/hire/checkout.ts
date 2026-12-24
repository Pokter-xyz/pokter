import { BUDGET_MIN } from './budget-limits';

/**
 * The one button on the checkout, and the line under it.
 *
 * A hire was four screens, each with its own button. It is one page now, so
 * the button carries what the screens did: it always names the next thing
 * that has to happen, and when it cannot be pressed the line under it says
 * why. Decided here, from facts the page already has, so the order can be
 * read and tested in one place.
 *
 * It decides what is said, never whether money may move. The page refuses to
 * fund on its own check, and the hook refuses again before any wallet is asked.
 */

/** The part of the page that has to change before the button can be pressed. */
export type CheckoutPart = 'notices' | 'brief' | 'request' | 'budget' | 'pay' | 'check';

export interface CheckoutAction {
  does: 'price' | 'connect' | 'switch' | 'pay';
  label: string;
  hint: string;
  disabled: boolean;
  busy: boolean;
  /** Where to look, when something on the page is in the way. */
  look: CheckoutPart | null;
}

export interface CheckoutState {
  agentName: string;
  networkLabel: string;
  testnet: boolean;
  /** The agent signs its own price; false when Pokter carries the brief and the buyer sets a budget. */
  signsPrice: boolean;
  /** Why the brief cannot be sent yet, in a sentence, or null. Empty when nothing has been written. */
  briefProblem: string | null;
  /** The request compiled from the brief: not yet, missing answers, holding a value that does not fit, or complete. */
  request: 'none' | 'missing' | 'misfit' | 'complete';
  /** Being worked out, or asked of the agent. */
  asking: boolean;
  /** The last ask did not come back with a price. */
  refused: boolean;
  /** The brief was edited after it was priced. */
  outdated: boolean;
  /** There is a price, or a checked brief, for exactly what is on the page. */
  priced: boolean;
  /** Why this price cannot be paid from here at all, and which part of the page explains it. */
  unpayable: { hint: string; look: CheckoutPart } | null;
  wallet: 'none' | 'wrong-network' | 'needs-browser-wallet' | 'ready';
  /** An earlier payment from this wallet has to be settled first. */
  held: boolean;
  /** The payment is under way in the wallet. */
  paying: boolean;
  /** Whether the wallet can cover the price. */
  cover: 'yes' | 'checking' | 'unknown' | 'no';
  /** What will be paid, in words: "0.05 USDT". Empty when it cannot be worked out. */
  cost: string;
  /** Ticks still missing, and how many the page asks for. */
  ticksLeft: number;
  ticks: number;
  /** How long the agent waits for its money after delivering, in words, once read. */
  reviewWindow: string | null;
}

/** What is left, never what there was: "all three" beside a box already ticked reads as a fault. */
function ticksToGo(left: number, all: number): string {
  if (left === 1) return all === 1 ? 'Tick the box to pay.' : 'One box left to tick.';
  if (left < all) return `${left === 2 ? 'Two' : 'Three'} boxes left to tick.`;
  return `Tick ${all === 2 ? 'both' : all === 3 ? 'all three' : 'all four'} boxes to pay.`;
}

export function checkoutAction(s: CheckoutState): CheckoutAction {
  const act = (does: CheckoutAction['does'], label: string, hint: string, rest: Partial<CheckoutAction> = {}): CheckoutAction => ({ does, label, hint, disabled: false, busy: false, look: null, ...rest });
  const priceLabel = s.signsPrice ? 'Get the price' : 'Check the brief';

  if (s.paying) return act('pay', 'Paying', 'Follow your wallet. Keep this page open.', { disabled: true, busy: true });
  if (s.asking) return act('price', `Asking ${s.agentName}`, 'Usually a few seconds. Nothing is paid.', { disabled: true, busy: true });

  if (!s.priced) {
    if (s.request === 'missing') return act('price', priceLabel, `${s.agentName} needs one more thing from you.`, { disabled: true, look: 'request' });
    if (s.request === 'misfit') return act('price', priceLabel, 'One value does not fit what the agent asked for.', { disabled: true, look: 'request' });
    if (s.briefProblem !== null) return act('price', priceLabel, s.briefProblem || 'Write what you need first.', { disabled: true, look: 'brief' });
    if (s.refused) return act('price', 'Ask again', 'Free. Change the brief first if the agent said why.');
    if (s.outdated) return act('price', s.signsPrice ? 'Get a new price' : priceLabel, 'You changed the brief, so the old price no longer covers it.');
    return act('price', priceLabel, s.signsPrice ? `Free. ${s.agentName} reads your brief and signs a price.` : `Free. Pokter asks ${s.agentName} whether it can use your brief.`);
  }

  if (s.unpayable) return act('pay', `Pay ${s.cost}`.trim(), s.unpayable.hint, { disabled: true, look: s.unpayable.look });
  if (s.wallet === 'wrong-network') return act('switch', `Switch to ${s.networkLabel}`, 'Your wallet is on another network.');
  if (s.wallet === 'needs-browser-wallet') return act('connect', 'Connect a browser wallet', `The price is ${s.cost}. Nothing moves yet.`);
  if (s.wallet === 'none') return act('connect', 'Connect wallet', `The price is ${s.cost}. Nothing moves yet.`);

  const pay = (hint: string, rest: Partial<CheckoutAction> = {}) => act('pay', `Pay ${s.cost}`, hint, rest);
  if (s.held) return pay('An earlier payment from this wallet has to be settled first.', { disabled: true, look: 'notices' });
  if (s.cover === 'checking') return pay('Checking what this wallet can pay with.', { disabled: true });
  if (s.cover === 'unknown') return pay('Pokter could not read what this wallet can pay with.', { disabled: true, look: 'pay' });
  if (s.cover === 'no') return pay('Nothing in this wallet covers it yet.', { disabled: true, look: 'pay' });
  if (s.ticksLeft > 0) return pay(ticksToGo(s.ticksLeft, s.ticks), { disabled: true, look: 'check' });
  const until = s.reviewWindow ? `Paid to ${s.agentName} ${s.reviewWindow} after it delivers.` : `Paid to ${s.agentName} once it has delivered and the review window has passed.`;
  return pay(`${s.testnet ? 'Test tokens, held' : 'Held'} in escrow. ${until}`);
}

/**
 * What a $U hire is funded with once the agent has signed a price: that
 * price, and nothing for the buyer to type.
 *
 * Kept to six decimals, rounded up, so the figure on the page and the amount
 * in the transaction are the same number and never a hair under what was
 * signed. A price below the least Pokter funds is paid at that least. The
 * cap only keeps an absurd price printable; the page refuses it by name.
 */
export function budgetForSignedPrice(amountRaw: string | bigint, decimals = 18): number {
  const step = 10n ** BigInt(decimals - 6);
  const millionths = (BigInt(amountRaw) + step - 1n) / step;
  return Math.min(1_000_000, Math.max(BUDGET_MIN, Number(millionths) / 1e6));
}
