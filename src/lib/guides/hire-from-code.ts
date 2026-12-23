import { touchstone } from '@/lib/house/agents/touchstone';

/**
 * The commands and code the "Hire from your own code" guide shows.
 *
 * Apart from the page so a test can hold them to the example they describe
 * (`public/examples/hire-from-code.mjs`): a guide whose snippet imports a
 * name the file no longer has is worse than no guide.
 */
const FILE = '/examples/hire-from-code.mjs';
const TASK = 'Check the BNB Chain token 0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82 before a buy: is it safe to trade, and why.';

export const HIRE_FROM_CODE = {
  file: FILE,
  get: `npm install viem@2
curl -O https://pokter.xyz${FILE}`,
  askPrice: `node hire-from-code.mjs --price "${TASK}"`,
  env: `PRIVATE_KEY=0x...
MAX_PRICE=${touchstone.priceU}`,
  hire: `node --env-file=.env hire-from-code.mjs "${TASK}"`,
  inYourAgent: `import { privateKeyToAccount } from 'viem/accounts';
import { hire, readAnswer, NETWORKS } from './hire-from-code.mjs';

const network = NETWORKS.testnet; // NETWORKS.mainnet for real money
const account = privateKeyToAccount(process.env.PRIVATE_KEY);

export async function isSafeToBuy(token) {
  const { jobId } = await hire({
    network,
    account,
    task: \`Check the BNB Chain token \${token} before a buy: is it safe to trade, and why.\`,
    maxPrice: ${touchstone.priceU}, // refuse anything dearer
    onStep: (step, detail) => console.log(step, detail), // save the job's number from here
  });
  const { answer } = await readAnswer({ network, jobId });
  return answer.verdict === 'Safe'; // or Caution, or Avoid
}`,
} as const;
