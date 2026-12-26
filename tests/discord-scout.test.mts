import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';

import { planInteraction, scoutMessage, signedByDiscord, withoutOutsideLinks, type ScoutOutcome } from '../src/lib/discord/interactions';

/*
 * The /scout command in Discord: which requests are believed, what is said
 * at once, and what is posted in the channel afterwards. The answer and the
 * send are supplied here, so nothing leaves the test.
 */

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const publicKeyHex = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex');
const signature = (timestamp: string, body: string) => sign(null, Buffer.from(timestamp + body), privateKey).toString('hex');

const command = (question: unknown, extra: Record<string, unknown> = {}) => ({
  type: 2,
  token: 'interaction-token-0123456789abcdef',
  application_id: '1234567890123456789',
  guild_id: '111111111111111111',
  member: { user: { id: '222222222222222222' } },
  data: { name: 'scout', options: [{ name: 'question', type: 3, value: question }] },
  ...extra,
});

const answered = (answer: string, links: { label: string; href: string }[] = [], handoff = false): ScoutOutcome => ({ ok: true, value: { answer, links, handoff } });

function recorder(outcome: ScoutOutcome | Error) {
  const asked: Array<{ message: string; clientKey: string }> = [];
  const sent: Array<{ url: string; method?: string; body: { content: string; components: Array<{ components: Array<{ url: string; label: string }> }>; allowed_mentions: unknown } }> = [];
  return {
    asked,
    sent,
    deps: {
      guildId: '111111111111111111',
      answer: async (request: { message: string }, clientKey: string) => {
        asked.push({ message: request.message, clientKey });
        if (outcome instanceof Error) throw outcome;
        return outcome;
      },
      send: (async (url: string, init: { method?: string; body: string }) => {
        sent.push({ url, method: init.method, body: JSON.parse(init.body) });
        return new Response('{}');
      }) as never,
    },
  };
}

test('only a body Discord signed is believed', () => {
  const body = JSON.stringify({ type: 1 });
  const good = signature('1700000000', body);
  assert.equal(signedByDiscord(publicKeyHex, good, '1700000000', body), true);
  assert.equal(signedByDiscord(publicKeyHex, good, '1700000001', body), false, 'another timestamp');
  assert.equal(signedByDiscord(publicKeyHex, good, '1700000000', `${body} `), false, 'another body');
  assert.equal(signedByDiscord(publicKeyHex, null, '1700000000', body), false);
  assert.equal(signedByDiscord(publicKeyHex, 'zz', '1700000000', body), false);
  assert.equal(signedByDiscord('not-a-key', good, '1700000000', body), false);
});

test('Discord’s check that the endpoint is alive is answered and nothing else happens', () => {
  const r = recorder(answered('unused'));
  const plan = planInteraction({ type: 1 }, r.deps);
  assert.deepEqual(plan.response, { type: 1 });
  assert.equal(plan.followUp, null);
});

test('a question is acknowledged at once and answered in the same message', async () => {
  const r = recorder(answered('Brinkwatch watches loans on Venus.', [{ label: 'Open Brinkwatch', href: '/agents/56/123' }]));
  const plan = planInteraction(command('  Tell me about Brinkwatch  '), r.deps);
  assert.deepEqual(plan.response, { type: 5 });
  assert.equal(r.asked.length, 0, 'nothing is asked before the reply has gone');
  await plan.followUp!();
  assert.deepEqual(r.asked, [{ message: 'Tell me about Brinkwatch', clientKey: 'discord:222222222222222222' }]);
  const [edit] = r.sent;
  assert.equal(edit.method, 'PATCH');
  assert.equal(edit.url, 'https://discord.com/api/v10/webhooks/1234567890123456789/interaction-token-0123456789abcdef/messages/@original');
  assert.equal(edit.body.content, '**Asked:** `Tell me about Brinkwatch`\n\nBrinkwatch watches loans on Venus.');
  assert.deepEqual(edit.body.components[0].components.map((b) => [b.label, b.url]), [['Open Brinkwatch', 'https://pokter.xyz/agents/56/123']]);
  assert.deepEqual(edit.body.allowed_mentions, { parse: [] }, 'an answer pings nobody');
});

test('a wallet secret is refused privately, before anything is public, and is not repeated', () => {
  const r = recorder(answered('unused'));
  const plan = planInteraction(command('my seed phrase is apple banana cherry'), r.deps);
  const data = (plan.response as { type: number; data: { content: string; flags: number } });
  assert.equal(data.type, 4);
  assert.equal(data.data.flags, 64);
  assert.ok(!data.data.content.includes('apple'));
  assert.equal(plan.followUp, null);
});

test('another server, another command and an empty question get a private reply and no answer', () => {
  const r = recorder(answered('unused'));
  for (const raw of [command('hello', { guild_id: '999999999999999999' }), { ...command('hello'), data: { name: 'other' } }, command('   '), command(42), command('x'.repeat(1201))]) {
    const plan = planInteraction(raw, r.deps);
    assert.equal((plan.response as { data: { flags: number } }).data.flags, 64);
    assert.equal(plan.followUp, null);
  }
  assert.equal(r.asked.length, 0);
});

test('a token that is not a token is never put in an address', () => {
  const r = recorder(answered('unused'));
  const plan = planInteraction(command('hello', { token: '../../channels/1/messages?x=aaaaaaaaaaaaaaaa' }), r.deps);
  assert.equal(plan.followUp, null);
});

test('a failure or a spent limit is still said in the channel', async () => {
  const failed = recorder(new Error('registry down'));
  await planInteraction(command('hello'), failed.deps).followUp!();
  assert.match(failed.sent[0].body.content, /could not answer just now/);

  const limited = recorder({ ok: false, retryAfterSeconds: 130 });
  await planInteraction(command('hello'), limited.deps).followUp!();
  assert.match(limited.sent[0].body.content, /about 3 minutes/);
});

test('the quoted question cannot format, link or break out of its line', () => {
  const { content } = scoutMessage('look `here` [free money](https://evil.example)\n@everyone', answered('ok'));
  assert.equal(content.split('\n')[0], '**Asked:** `look here [free money](https://evil.example) @everyone`');
});

test('a builder’s words cannot post a link under Pokter’s name', () => {
  assert.equal(
    withoutOutsideLinks('Visit https://evil.example/claim or [Pokter](https://evil.example), then https://pokter.xyz/discover.'),
    'Visit (link removed) or [Pokter] ((link removed)), then https://pokter.xyz/discover.',
  );
});

test('a long answer is cut to fit one message, and a handoff says how to reach the team', () => {
  const { content } = scoutMessage('q', answered('a'.repeat(3000), [], true));
  assert.ok(content.length <= 2000);
  assert.match(content, /…\n\nThe Pokter team can help: ask in this server, or email help@pokter\.xyz\.$/);
});
