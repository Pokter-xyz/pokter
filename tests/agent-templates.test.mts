import assert from 'node:assert/strict';
import test from 'node:test';

import { CATEGORIES } from '../src/lib/agents/categories';
import { AGENT_TEMPLATES, AGENT_TEMPLATES_COMMAND, AGENT_TEMPLATES_REPO, agentTemplateUrl } from '../src/lib/builder/agent-templates';
import { llmsText } from '../src/lib/discovery/llms';
import { FEATURES } from '../src/lib/features/catalogue';

test('there is a working agent to copy for four kinds of work, a token check, and anything else', () => {
  const covered = AGENT_TEMPLATES.map((t) => t.category);
  for (const category of ['health-factor', 'yield', 'rebalancing', 'grid-trading', 'token-safety', null]) assert.ok(covered.includes(category as never), String(category));
  const known = new Set<string>(CATEGORIES.map((c) => c.id));
  for (const category of covered) assert.ok(category === null || known.has(category), String(category));
});

test('every template links to its own folder in the public repository', () => {
  const urls = AGENT_TEMPLATES.map((t) => agentTemplateUrl(t.id));
  assert.equal(new Set(urls).size, AGENT_TEMPLATES.length);
  for (const url of urls) assert.match(url, /^https:\/\/github\.com\/Pokter-xyz\/agent-templates\/tree\/main\/templates\/[a-z-]+$/);
});

test('an assistant reading about Pokter is given the repository and the command', () => {
  const text = llmsText({ base: 'https://pokter.xyz', api: 'https://pokter.xyz/api/v1', escrows: [] });
  assert.ok(text.includes(AGENT_TEMPLATES_REPO));
  assert.ok(text.includes(AGENT_TEMPLATES_COMMAND));
  assert.ok(FEATURES.some((feature) => feature.href === '/build/templates'));
});
