/**
 * Keeping an agent's example wallet from becoming the buyer's account.
 *
 * Templates built from an agent's own card copy its example brief as
 * written, and some examples name a real wallet: Brinkwatch's first is
 * "Venus health factor for 0x0aEe…9aB7 and the repay that restores 1.5".
 * Choosing it sent a report on someone else's position as though it were
 * the buyer's. Other examples leave "0x…" for the reader to fill, which an
 * agent can only refuse.
 *
 * An address in the brief that also appears in one of the agent's own
 * examples is treated as the example's, until the buyer replaces it or
 * says they mean it. Edits do not hide it: the comparison is against the
 * examples, not the template that was last clicked.
 */
const ADDRESS = /0x[0-9a-fA-F]{40}/g;

/** What an example's account address becomes when it is put in the brief: the buyer's to fill. */
export const WALLET_PLACEHOLDER = '[wallet address]';
/** The same for a token an example leaves blank: "Is 0x… a honeypot?" asks for a token, not a wallet. */
export const TOKEN_PLACEHOLDER = '[token address]';
const PLACEHOLDER = /0x(?:…|\.{2,})(?![0-9a-fA-F])/g;

/**
 * What the words just before an address say it is.
 *
 * Every address in an example was treated as somebody's account, so a
 * brief naming a token, pool or vault offered the buyer "Use my wallet"
 * for it — which would swap a contract Pokter is asked to read for the
 * buyer's own address and produce a brief the agent must refuse.
 *
 * Only a clear non-account cue excuses an address, not the absence of an
 * account one. An example's wallet reaching a funded job is the worse
 * failure of the two: it funded two mainnet jobs that can never complete,
 * which is why this file exists.
 */
const NOT_AN_ACCOUNT = /\b(token|contract|pool|pair|vault|market|asset|collection|router|factory|lp|nft|mint|erc-?20|erc-?721)\b(?:\s+address\b)?["'\s:=,._-]{0,24}$/i;
const NAMED_TOKEN = /\b(token|asset|mint|erc-?20)\b(?:\s+address\b)?["'\s:=,._-]{0,24}$/i;
/** Words that make the address after them somebody's: "my wallet", "the positions of", "health factor for". */
const AN_ACCOUNT = /\b(wallet|account|holder|borrower|portfolio|positions?|loan|health factor|liquidation)\b(?:\s+(?:address|of|for|at|in|is|on))*["'\s:=,._-]{0,24}$/i;
/**
 * A question only a token can be the subject of. "Is 0x… safe to buy?"
 * names nothing before the address, and read as a wallet it offered to
 * replace the token with the buyer's own address.
 */
const TOKEN_QUESTION = /\b(honey ?pot|rug(?: ?pull)?|token (?:safety|risk|check|audit)|safe to (?:buy|trade|ape)|(?:buy|sell) tax|before (?:a|I|you) buy)\b/i;

type Subject = 'token' | 'other' | 'account' | 'unsaid';

/** What the brief says the address at `index` is: the words just before it, then the question its sentence asks. */
function subjectAt(text: string, index: number): Subject {
  const before = text.slice(Math.max(0, index - 40), index);
  if (NOT_AN_ACCOUNT.test(before)) return NAMED_TOKEN.test(before) ? 'token' : 'other';
  if (AN_ACCOUNT.test(before)) return 'account';
  const start = Math.max(...['. ', '? ', '! ', '; ', '\n'].map((stop) => text.lastIndexOf(stop, index - 1) + 1));
  const rest = text.slice(index).search(/[.?!;](?:\s|$)|\n/);
  return TOKEN_QUESTION.test(text.slice(start, rest < 0 ? text.length : index + rest)) ? 'token' : 'unsaid';
}

/** What each mention of an address in `text` says it is. */
function subjectsOf(text: string): Map<string, Subject[]> {
  const subjects = new Map<string, Subject[]>();
  for (const match of text.matchAll(ADDRESS)) {
    const address = match[0].toLowerCase();
    subjects.set(address, [...(subjects.get(address) ?? []), subjectAt(text, match.index)]);
  }
  return subjects;
}

const isNotAccount = (subject: Subject) => subject === 'token' || subject === 'other';

/** Addresses in `text` that its own words say are not an account. */
export function nonAccountAddresses(task: string): Set<string> {
  return new Set([...subjectsOf(task)].filter(([, subjects]) => subjects.some(isNotAccount)).map(([address]) => address));
}

/** What an address an example leaves as "0x…" becomes in the brief. */
export function placeholderAt(text: string, index: number): string {
  return subjectAt(text, index) === 'token' ? TOKEN_PLACEHOLDER : WALLET_PLACEHOLDER;
}

/** What is still left to fill, as the instruction to fill it, or null when nothing is. */
export function placeholderIssue(task: string): string | null {
  if (task.includes(WALLET_PLACEHOLDER)) return `replace ${WALLET_PLACEHOLDER} with the wallet to check`;
  if (task.includes(TOKEN_PLACEHOLDER)) return `replace ${TOKEN_PLACEHOLDER} with the token to check`;
  const blank = [...task.matchAll(PLACEHOLDER)][0];
  return blank ? `replace “0x…” with the ${subjectAt(task, blank.index) === 'token' ? 'token' : 'wallet'} to check` : null;
}

export interface ExampleWalletCheck {
  /** Example addresses still in the brief and not confirmed. */
  exampleWallets: string[];
  /** A "0x…" left for the buyer to fill. */
  placeholder: boolean;
}

export function checkExampleWallets(task: string, examples: readonly string[], confirmed: ReadonlySet<string> = new Set()): ExampleWalletCheck {
  const inExamples = examples.map(subjectsOf);
  const fromExamples = (address: string) => inExamples.flatMap((subjects) => subjects.get(address) ?? []);
  /*
   * Judged where the buyer will read it: an address the examples introduce
   * as a token can still be the account in this brief, and the warning is
   * about this brief. Only when the brief does not say is the card's own
   * word taken, and then only if every example agrees it is no account.
   */
  const isExampleWallet = ([address, subjects]: [string, Subject[]]) => {
    const introduced = fromExamples(address);
    if (introduced.length === 0 || confirmed.has(address) || subjects.some(isNotAccount)) return false;
    return subjects.includes('account') || !introduced.every(isNotAccount);
  };
  return {
    exampleWallets: [...subjectsOf(task)].filter(isExampleWallet).map(([address]) => address),
    placeholder: placeholderIssue(task) !== null,
  };
}

/** The brief with one address swapped for another, every occurrence, case-insensitively. */
export function replaceWallet(task: string, from: string, to: string): string {
  return task.replace(new RegExp(from.replace(/^0x/i, '0x'), 'gi'), to);
}
