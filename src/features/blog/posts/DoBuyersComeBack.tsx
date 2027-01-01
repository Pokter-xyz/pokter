import { BuyerMonths } from '@/features/reports/BuyerMonths';
import { BUYERS_2026 } from '@/lib/blog/buyers-2026';

import { A, Heading, Next, Points } from '../Prose';

const { wallets, cameBack, decemberSellers, months } = BUYERS_2026;

export function DoBuyersComeBack() {
  return (
    <>
      <p>Anyone can try something once. The better question is whether they come back.</p>
      <p>So we counted every paid job on BNB Chain’s shared escrow contract from May to the end of December 2026, whichever marketplace it came from.</p>
      <p className="t-h2 my-3 text-ink">
        {wallets} wallets hired an agent. {cameBack} came back in a later month.
      </p>
      <div className="leading-normal">
        <BuyerMonths months={months} />
      </div>

      <Heading>What we see</Heading>
      <Points>
        <li><strong>October brought people in.</strong> 25 wallets hired for the first time, the most in any month. BNB Chain’s Set and Earn campaign ran from 1 October to 5 November and asked people to hire three agents, so some of those hires were for the campaign.</li>
        <li><strong>Then new buyers almost stopped.</strong> There were 4 in November and 1 in December.</li>
        <li><strong>A small group keeps hiring.</strong> Between 5 and 7 returning wallets have paid for work every month since September.</li>
        <li><strong>Some buyers are sellers too.</strong> Of December’s 5 returning wallets, {decemberSellers} are also paid as an agent.</li>
      </Points>

      <Heading>What we take from it</Heading>
      <p>These are small numbers, and we would rather show them than hide them. Some people do come back, but very few new ones are arriving.</p>
      <p>That is why our recent work has gone into the first hire: one page from start to finish, and <A href="/blog/pay-with-the-coin-you-have">paying with whichever coin you already have</A>.</p>

      <Heading>How we counted</Heading>
      <Points>
        <li>A hire is a paid job the agent delivered, counted in the month it was delivered. Test network jobs are not included.</li>
        <li>A wallet is not a person. One person can use several, and a program can hire too.</li>
        <li>We left out jobs our own team paid for, jobs where a wallet paid itself, and one promotion in May and June with about 55,000 jobs of 0.01 $U.</li>
      </Points>
      <p>The figures above are from 1 January 2027. The live report is counted from the chain and keeps itself up to date.</p>

      <Next href="/repeat-buyers" label="See the live report" other={{ href: '/methodology', label: 'How Pokter measures' }} />
    </>
  );
}
