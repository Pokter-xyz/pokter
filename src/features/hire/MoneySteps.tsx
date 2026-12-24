import { describeSeconds, jobLifetimeSeconds } from '@/lib/erc8183/deadline';

/**
 * Where the money is, from paying to the end, in three parts.
 *
 * The one thing a buyer has to believe before paying is that the agent
 * cannot simply take it, so this sits right under the total and the button,
 * where it can be read without leaving them. Every length here is this
 * escrow's own, read from its policy: 15 minutes to check on testnet, 7 days
 * on mainnet. Until it is read the page says so in words rather than
 * guessing a number.
 */
export function MoneySteps({ deliverySeconds, disputeSeconds, relayed, paid }: {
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
    { when: 'Now', what: paid ? 'It is in escrow. The agent can’t take it yet.' : 'Into escrow. The agent can’t take it yet.' },
    { when: `Within ${describeSeconds(deliverySeconds)}`, what: relayed ? 'Pokter brings back the agent’s answer and you read it.' : 'The agent delivers and you read it.' },
    {
      when: window ? `${window} to check it` : 'Time to check it',
      what: `Then the agent is paid, unless a dispute succeeds. Nothing delivered? Take it all back${total ? ` ${total} after paying` : ' after the deadline'}.`,
    },
  ];
  return (
    <section>
      <h2 className="text-[14.5px] font-semibold leading-snug">{paid ? 'What happens next' : 'What happens to your money'}</h2>
      <ol className="mt-3 grid gap-3 @[40rem]:grid-cols-3 @[40rem]:gap-6 @[56rem]:grid-cols-1 @[56rem]:gap-3">
        {steps.map((step, i) => (
          <li key={step.when} className="relative pl-5">
            {/* The line runs from one step to the next, wherever they are stacked. */}
            {i < steps.length - 1 && <span aria-hidden className="absolute -bottom-4 left-1 top-3 w-px bg-rule-strong @[40rem]:hidden @[56rem]:block" />}
            <span aria-hidden className="absolute left-0 top-[5px] size-[9px] rounded-[3px] bg-signal" />
            <p className="text-[13.5px] font-medium leading-snug">{step.when}</p>
            <p className="text-pretty text-[13px] leading-snug text-ink-2">{step.what}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
