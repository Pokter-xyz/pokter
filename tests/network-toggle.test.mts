import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { NetworkToggle } from '../src/shell/wallet/NetworkToggle';

type Props = Parameters<typeof NetworkToggle>[0];
const draw = (props: Partial<Props>) => renderToStaticMarkup(createElement(NetworkToggle, { chainId: 56, onChange: () => {}, busy: false, ...props }));
/** What a press asks for, without a browser: the button's own handler. */
function press(props: Pick<Props, 'chainId' | 'busy'>): number[] {
  const asked: number[] = [];
  (NetworkToggle({ ...props, onChange: (id) => asked.push(id) }) as { props: { onClick: () => void } }).props.onClick();
  return asked;
}

test('on is Mainnet and off is Testnet, in the word, the colour and what a screen reader hears', () => {
  const mainnet = draw({ chainId: 56 });
  assert.match(mainnet, /aria-checked="true" aria-label="Mainnet"/);
  assert.match(mainnet, />Mainnet</);
  assert.match(mainnet, /bg-ok/);
  const testnet = draw({ chainId: 97 });
  assert.match(testnet, /aria-checked="false" aria-label="Mainnet, now on Testnet"/);
  assert.match(testnet, />Testnet</);
  assert.match(testnet, /bg-signal/);
});

test('a press asks for the other network, and for nothing while the wallet is still deciding', () => {
  assert.deepEqual(press({ chainId: 56, busy: false }), [97]);
  assert.deepEqual(press({ chainId: 97, busy: false }), [56]);
  assert.deepEqual(press({ chainId: 97, busy: true }), []);
  assert.match(draw({ chainId: 97, busy: true }), /aria-checked="false"[^>]*aria-disabled="true"/);
});
