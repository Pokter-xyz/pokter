import assert from 'node:assert/strict';
import test from 'node:test';

import { listedRepositoryUrl } from '../src/lib/agents/repository-link';

const listing = (services: unknown) => ({ raw_metadata: { offchain_content: { services } } });

test('the link a builder listed is found, by the name Pokter writes and the short one', () => {
  /* As 97/2677 registers it. The indexer's `services` holds only the first two. */
  const chainPilot = [
    { name: 'MCP', endpoint: 'https://chainpilot.example/mcp', version: '2025-03-26' },
    { name: 'A2A', endpoint: 'https://chainpilot.example/.well-known/agent-card.json', version: '0.3.0' },
    { name: 'repo', endpoint: 'https://github.com/mana-devs/chainpilot' },
  ];
  assert.equal(listedRepositoryUrl(listing(chainPilot)), 'https://github.com/mana-devs/chainpilot');
  assert.equal(listedRepositoryUrl(listing([{ name: 'Repository', endpoint: ' https://github.com/acme/agent ' }])), 'https://github.com/acme/agent');
});

test('a link that is not https is passed over', () => {
  for (const endpoint of ['http://github.com/acme/agent', 'javascript:alert(1)', 'https://github.com/a b', `https://github.com/${'a'.repeat(400)}`, '', 7, null]) {
    assert.equal(listedRepositoryUrl(listing([{ name: 'repository', endpoint }])), null, String(endpoint).slice(0, 40));
  }
});

test('an unread or malformed registration lists none', () => {
  for (const agent of [{}, { raw_metadata: null }, { raw_metadata: {} }, { raw_metadata: { offchain_content: 'text' } }, listing('text'), listing([null, 'repo', { name: 'repo' }, { name: 5, endpoint: 'https://github.com/a/b' }]), listing([{ name: 'web', endpoint: 'https://acme.example' }])]) {
    assert.equal(listedRepositoryUrl(agent), null);
  }
});
