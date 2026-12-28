import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { privateKeyToAddress } from 'viem/accounts';

import { parseDeviceWalletChains } from '../src/lib/wallet/device/chains';
import { fromBase64Url, isDeviceWalletUser, newUserHandle, readFlags, toBase64Url } from '../src/lib/wallet/device/credential';
import { accountFromAnswer, keyFromAnswer, prfQuestion } from '../src/lib/wallet/device/derive';
import { forgetRecord, readRecord, saveRecord } from '../src/lib/wallet/device/record';

const QUESTION_HEX = '06334ae84d28113e03f957a90505c20858f53e3cda3a980dae555e25d568f474';
const KEY_HEX = '0x1283fc774854424b26b7ee0e0b13e8d8198f86daffa87c2d260d85095014466b';
const answer = () => Uint8Array.from({ length: 32 }, (_, i) => i + 1);

describe('the key a passkey stands for', () => {
  /*
   * Fixed for good. If either value changes, every wallet already made opens
   * as a different, empty one: change the code back, never this test.
   */
  it('never changes for the same passkey', async () => {
    assert.equal(Buffer.from(await prfQuestion()).toString('hex'), QUESTION_HEX);
    assert.equal(await keyFromAnswer(answer()), KEY_HEX);
    assert.equal((await accountFromAnswer(answer())).address, privateKeyToAddress(KEY_HEX));
  });

  it('is another wallet for another passkey', async () => {
    const other = answer();
    other[0] = 99;
    assert.notEqual(await keyFromAnswer(other), KEY_HEX);
  });

  it('wipes the passkey’s answer once the account is made', async () => {
    const used = answer();
    await accountFromAnswer(used);
    assert.deepEqual([...used], new Array(32).fill(0));
  });

  it('refuses an answer of another length', async () => {
    await assert.rejects(keyFromAnswer(new Uint8Array(16)), /32 bytes/);
  });

  it('tries again for a value the curve has no key for', async () => {
    const asked: string[] = [];
    const key = await keyFromAnswer(answer(), async (_, attempt) => {
      asked.push(attempt);
      return new Uint8Array(32).fill(asked.length === 1 ? 0 : asked.length === 2 ? 0xff : 7);
    });
    assert.deepEqual(asked, ['', '#1', '#2']);
    assert.equal(key, `0x${'07'.repeat(32)}`);
  });
});

describe('which passkeys open this wallet', () => {
  it('knows its own mark from an older passkey’s', () => {
    const own = newUserHandle();
    assert.equal(isDeviceWalletUser(own.buffer), true);
    assert.equal(isDeviceWalletUser(crypto.getRandomValues(new Uint8Array(32)).buffer), false);
    assert.equal(isDeviceWalletUser(null), false);
    assert.ok(own.length <= 64, 'a passkey’s user handle holds at most 64 bytes');
  });

  it('reads whether the passkey is backed up, and says so when it cannot tell', () => {
    const data = new Uint8Array(37);
    data[32] = 0x1d;
    assert.deepEqual(readFlags(data.buffer), { synced: true });
    data[32] = 0x0d;
    assert.deepEqual(readFlags(data.buffer), { synced: false });
    assert.deepEqual(readFlags(null), { synced: null });
  });

  it('keeps a credential’s id through storage', () => {
    const id = Uint8Array.from([0, 250, 251, 252, 62, 63, 255]);
    assert.doesNotMatch(toBase64Url(id.buffer), /[+/=]/);
    assert.deepEqual(fromBase64Url(toBase64Url(id.buffer)), id);
  });
});

describe('what the browser keeps', () => {
  const memory = () => {
    const kept = new Map<string, string>();
    return { kept, getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) };
  };
  const record = { credentialId: 'abc', address: privateKeyToAddress(KEY_HEX), synced: true } as const;

  it('is the passkey’s id and the public address, and nothing that signs', () => {
    const store = memory();
    saveRecord(record, store);
    assert.deepEqual(Object.keys(JSON.parse([...store.kept.values()][0])).sort(), ['address', 'credentialId', 'synced']);
    assert.deepEqual(readRecord(store), record);
    forgetRecord(store);
    assert.equal(store.kept.size, 0);
    assert.equal(readRecord(store), null);
  });

  it('reads a damaged entry as no wallet', () => {
    for (const bad of ['{', '{"credentialId":"a","address":"0x12"}', '[]', '7']) {
      const store = memory();
      saveRecord(record, store);
      forgetRecord(memory());
      store.kept.set([...store.kept.keys()][0], bad);
      assert.equal(readRecord(store), null);
    }
  });
});

describe('where it is offered', () => {
  it('is off unless turned on, and never on BNB Chain', () => {
    assert.deepEqual(parseDeviceWalletChains(undefined), []);
    assert.deepEqual(parseDeviceWalletChains('97'), [97]);
    assert.deepEqual(parseDeviceWalletChains('97,56'), [97]);
    assert.deepEqual(parseDeviceWalletChains('56'), []);
  });
});
