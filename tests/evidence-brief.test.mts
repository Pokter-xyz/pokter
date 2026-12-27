import assert from 'node:assert/strict';
import { test } from 'node:test';

import { EVIDENCE_AGENT, evidenceCard } from '../src/lib/evidence/agent';
import { evidenceSubject } from '../src/lib/evidence/brief';
import job1585 from './fixtures/job-1585.json' with { type: 'json' };

/* Sentences buyers paid Pokter Evidence for on testnet, jobs 1585 and 1663. */
const REAL = [
  (JSON.parse(job1585.description) as { task: string }).task,
  'Report what Pokter has measured about agent 97/2618 (Brinkwatch by Pokter) on BNB Chain Testnet: how many times it was called, how many times it answered, whether its signed price can be settled by the ERC-8183 escrow, and where each number came from.',
];

test('an agent named in a sentence is the one reported on', () => {
  for (const brief of [...REAL, 'Report on agent eip155:97:2618, please.'])
    assert.deepEqual(evidenceSubject(brief, 56), { ok: true, chainId: 97, tokenId: '2618' }, brief.slice(0, 40));
});

test('every way of naming an agent the card publishes still works on its own', () => {
  const published = evidenceCard(new URL('https://pokter.xyz')).skills.find((skill) => skill.id === EVIDENCE_AGENT.skillId)?.examples ?? [];
  assert.equal(published.length, 2);
  for (const example of published) assert.equal(evidenceSubject(example, 56).ok, true, example);
  for (const bare of ['303779', '#303779', ' 303779 ']) assert.deepEqual(evidenceSubject(bare, 56), { ok: true, chainId: 56, tokenId: '303779' });
});

test('a brief naming no agent is told how to name one', () => {
  for (const brief of ['', 'Analyse the requested onchain objective.', 'Report on agent 2618', 'Report on agent 1/2618 on Ethereum', 'Due 22/10 at 11:18']) {
    const subject = evidenceSubject(brief, 56);
    assert.ok(!subject.ok, brief);
    assert.match(subject.error, /names no agent/);
    assert.match(subject.need, /"56\/303779" or "eip155:97:2554"/);
  }
});

test('two agents are never chosen between', () => {
  const subject = evidenceSubject('Compare 97/2618 with 56/303779', 56);
  assert.deepEqual(subject, { ok: false, error: 'The brief names more than one agent (97/2618, 56/303779)', need: 'Ask about one agent at a time.' });
});
