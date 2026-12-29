/** One line of the progress list while a browser wallet funds a hire. */
export interface ProgressStep {
  id: string;
  label: string;
  hint: string;
}

/** A swap the hire starts with: what is spent, and what it buys. */
export interface SwapStep {
  from: string;
  to: string;
  /** Whether what is spent is a token, which the wallet has to allow first. */
  fromToken: boolean;
}

/**
 * The steps a browser-wallet hire goes through, in order.
 *
 * The swap is listed only for a hire that starts with one. That is decided
 * before the list is drawn and does not change while it is on screen: a list
 * that grows under the reader is worse than either version of it.
 */
export function externalSteps(
  swap: SwapStep | null,
  { onePasskeyApproval = false, feeTopUp = false }: {
    /** The whole hire is one approval on this page, so its parts are not listed as steps of their own. */
    onePasskeyApproval?: boolean;
    /** Pokter sends the wallet its network fee before asking for that approval. */
    feeTopUp?: boolean;
  } = {},
): ProgressStep[] {
  const job: ProgressStep[] = onePasskeyApproval
    ? [{ id: 'creating', label: 'Creating and funding the job', hint: 'Approve with your passkey. One transaction.' }]
    : [
        { id: 'creating', label: 'Creating the job', hint: 'Approve in your wallet. This records the job and its terms.' },
        { id: 'registering', label: 'Registering the job', hint: 'Approve in your wallet.' },
        { id: 'budgeting', label: 'Setting the budget', hint: 'Approve in your wallet.' },
        { id: 'approving', label: 'Approving exactly the budget', hint: 'Lets the escrow take this amount and no more.' },
        { id: 'funding', label: 'Funding escrow', hint: 'The payment moves into escrow, not to the agent.' },
      ];
  return [
    { id: 'quote', label: 'Getting the agent’s signed quote', hint: 'The price for this exact task, signed by its wallet.' },
    ...(feeTopUp ? [{ id: 'sponsoring', label: 'Covering the network fee', hint: 'Pokter is sending this wallet the fee. Nothing to approve.' }] : []),
    { id: 'connecting', label: 'Checking your wallet', hint: 'Making sure the right account and network are selected.' },
    ...(swap
      ? [{
          id: 'swapping',
          label: `Swapping ${swap.from} for ${swap.to}`,
          hint: swap.fromToken ? 'Two approvals: one to allow this amount, one to swap it. What you buy stays in your wallet.' : 'One approval. Anything the swap does not need is sent back.',
        }]
      : []),
    ...job,
    { id: 'confirming', label: 'Waiting for confirmation', hint: 'Usually a few seconds on BNB Chain.' },
  ];
}
