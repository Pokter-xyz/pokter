import { describeSeconds, jobLifetimeSeconds } from '@/lib/erc8183/deadline';
import { Part } from './CheckoutFrame';

/**
 * Where the money is, from paying to the end, in three parts.
 *
 * The one thing a buyer has to believe before paying is that the agent
 * cannot simply take it. Every length here is this escrow's own, read from
 * its policy: 15 minutes to check on testnet, 7 days on mainnet. Until it is
 * read the page says so in words rather than guessing a number.
 */
export function MoneySteps({ agentName, deliverySeconds, disputeSeconds, relayed, paid }: {
  agentName: string;
  deliverySeconds: number;
  /** The escrow's review window, or null while it is being read. */
  disputeSeconds: number | null;
  /** Pokter carries the brief and brings the answer back. */
  relayed: boolean;
  paid: boolean;
}) {
  const window = disputeSeconds === null ? null : describeSeconds(disputeSeconds);
  const total = disputeSeconds === null ? null : describeSeconds(jobLifetimeSeconds(disputeSeconds, deliverySeconds));
  const steps = [
    { when: 'Now', what: paid ? `Your money is in escrow. ${agentName} can’t take it yet.` : `You pay into escrow, not to ${agentName}. It can’t take the money yet.` },
    { when: `Within ${describeSeconds(deliverySeconds)}`, what: `${relayed ? `Pokter brings back ${agentName}’s answer` : `${agentName} delivers`} and you read it.` },
    {
      when: window ? `${window} to check it` : 'Time to check it',
      what: `Then ${agentName} is paid, unless a dispute succeeds. Nothing delivered? Take it all back${total ? ` ${total} after paying` : ' after the deadline'}.`,
    },
  ];
  return (
    <Part title={paid ? 'What happens next' : 'What happens to your money'}>
      <ol className="grid gap-4 @[40rem]:grid-cols-3 @[40rem]:gap-6">
        {steps.map((step) => (
          <li key={step.when}>
            <p className="mb-1 flex items-center gap-2 text-[14.5px] font-medium">
              <span aria-hidden className="size-[9px] shrink-0 rounded-[3px] bg-signal" />
              {step.when}
            </p>
            <p className="text-pretty text-[13.5px] leading-relaxed text-ink-2">{step.what}</p>
          </li>
        ))}
      </ol>
    </Part>
  );
}
