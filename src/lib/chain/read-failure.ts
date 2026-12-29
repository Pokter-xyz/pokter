/** The EVM stopping of its own accord: the contract's doing, whichever node ran it. */
const HALTED = /execution reverted|out of gas|invalid opcode|invalid jump|stack (?:under|over)flow/i;

const CONTRACT_ANSWERS = new Set([
  'ContractFunctionRevertedError',
  'ContractFunctionZeroDataError',
  'AbiDecodingZeroDataError',
  'AbiDecodingDataSizeTooSmallError',
  'PositionOutOfBoundsError',
  // A text field returned as bytes32, as older tokens return their symbol.
  'IntegerOutOfRangeError',
]);

const INTERNAL_ERROR = -32603;

/**
 * Whether the contract answered the call itself, rather than the call
 * never completing.
 *
 * A revert, an empty return from an address whose code has no such
 * function, or a return that does not decode as the declared type are all
 * the contract's own answer. Anything else (a timeout, a node refusing, an
 * error shape nobody anticipated) says nothing about the contract, so the
 * caller must not report it as a fact. The same split `registryOwnerRead`
 * makes.
 *
 * By name along the cause chain rather than `instanceof`: viem's errors
 * set their names, and a class check fails whenever two copies of viem are
 * loaded (its ESM and CommonJS builds side by side), which would turn every
 * revert into "the chain could not be read".
 */
export function contractAnswered(error: unknown): boolean {
  const chain: Error[] = [];
  for (let e: unknown = error; e instanceof Error && chain.length < 10; e = e.cause) chain.push(e);
  const says = (e: Error) => `${(e as { details?: unknown }).details ?? ''} ${e.message}`;
  if (chain.some((e) => HALTED.test(says(e)))) return true;
  // viem names a node's internal error a revert too, whatever it was about.
  if (chain.some((e) => (e as { code?: unknown }).code === INTERNAL_ERROR)) return false;
  return chain.some((e) => CONTRACT_ANSWERS.has(e.name));
}

/** A read's value, or `none` when the contract itself has no such answer. Throws when the chain could not be read. */
export async function answerOr<T, F>(read: Promise<T>, none: F): Promise<T | F> {
  try {
    return await read;
  } catch (error) {
    if (contractAnswered(error)) return none;
    throw error;
  }
}
