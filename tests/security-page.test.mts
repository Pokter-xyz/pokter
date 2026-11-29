import assert from 'node:assert/strict';
import test from 'node:test';

import { aiProHirePrompt } from '../src/lib/board/ai-pro-message';
import { hireChoicesReply } from '../src/lib/board/hire-reply';
import { HIRE_SKILL_MD } from '../src/lib/builders/hire-skill';
import { llmsText } from '../src/lib/discovery/llms';
import { hireFaq } from '../src/lib/guides/hire-faq';
import { buildIntegrationKit } from '../src/lib/integration/kit';

/*
 * What Pokter tells people about its security says what is true and no
 * more: nothing has been audited, Pokter holds no funds, and the escrow's
 * keys, the dispute router's included, are not Pokter's. The /security
 * page itself reads the escrow's addresses through the SDK, which these
 * tests cannot load; its custody rows come from `lib/erc8183/custody.ts`,
 * the table the risk disclosure and the developers page render.
 */

const escrows = buildIntegrationKit('https://pokter.xyz', [
  { chainId: 56, network: 'BNB Chain', commerce: '0x0000000000000000000000000000000000000001', router: '0x0000000000000000000000000000000000000002', policy: '0x0000000000000000000000000000000000000003', paymentToken: '0x0000000000000000000000000000000000000004' },
]).escrows;
const POKTERS_ROUTER = /Pokter(?:'|’)s (?:dispute )?router/;

test('the common questions answer whether Pokter is audited, and point at the security page', () => {
  const answer = hireFaq(escrows).find((q) => q.question === 'Is Pokter safe? Have its contracts been audited?')?.answer ?? '';
  assert.match(answer, /^Not audited yet: neither the ERC-8183 escrow contracts nor PokterBoard has had an independent security audit\./);
  assert.match(answer, /Pokter never holds your funds or your keys\./);
  assert.match(answer, /its administrator, a multisig Pokter does not hold, can replace its code and pause it\./);
  assert.doesNotMatch(answer, /\baudited by\b|\bpassed (an|its) audit\b/i);
  assert.ok(answer.endsWith('pokter.xyz/security lists every contract and who governs it.'));
});

test('llms.txt links the security page for assistants', () => {
  const body = llmsText({ base: 'https://pokter.xyz', api: 'https://pokter.xyz/api/v1', escrows });
  assert.ok(body.includes('- [Security](https://pokter.xyz/security): which contracts hold the money'));
  assert.match(body, /audit status \(none\n?\s*yet\)/);
});

test('nothing an assistant or a holder reads calls the escrow’s dispute router Pokter’s', () => {
  const prompt = aiProHirePrompt({ origin: 'https://pokter.xyz', commerce: '0xc0', router: '0xd0' });
  const choices = hireChoicesReply({ origin: 'https://pokter.xyz', wallet: '0xabc', choices: [], reviewWindow: '7 days' });
  for (const [what, text] of [['hire prompt', prompt], ['proposal list', choices], ['hire skill', HIRE_SKILL_MD]] as const) {
    assert.doesNotMatch(text, POKTERS_ROUTER, what);
  }
  assert.ok(prompt.includes("the escrow's dispute router 0xd0"));
  assert.ok(HIRE_SKILL_MD.includes("the escrow's dispute router"));
});
