import { DEVICE_WALLET_CHAINS } from '@/lib/wallet/device/chains';
import { approvalView } from '@/lib/wallet/device/approval-view';
import { approve, askToSign, refuse, showRequestsOn, type Waiting } from '@/lib/wallet/device/approvals';
import { createDeviceWallet, NoDeviceKey, openDeviceWallet, revealKey, unlock } from '@/lib/wallet/device/ceremony';
import { Refused } from '@/lib/wallet/device/errors';
import { createDeviceProvider } from '@/lib/wallet/device/provider';
import { deviceClient, jobTokenOf } from '@/lib/wallet/device/reads';
import { readRecord, type DeviceWalletRecord } from '@/lib/wallet/device/record';
import { isHeard, readAsk, toWire, wrap, type Ask, type OpenedWallet, type Reply } from '@/lib/wallet/device/signer/protocol';
import { spendingLimits } from '@/lib/wallet/device/spending';
import { devicePasskeyError } from '@/lib/wallet/passkey-errors';
import type { Address } from 'viem';

import { CONTRACTS } from './contracts';
import { button, card, facts, note, p, show, title } from './dom';

/*
 * Pokter's signing page: the only page that may ask for a real passkey
 * wallet's passkey, because the passkey is made for this address alone.
 *
 * It opens from pokter.xyz, takes one ask, shows it in its own words, signs
 * it if the person approves, answers and closes. It never sends the key, or
 * anything the key could be made from, to anybody.
 */

/** The sites that may ask, set when the page is built. */
const SITES = (process.env.SIGNER_SITES ?? '').split(',').filter(Boolean);

const asker = window.opener as Window | null;
let site: string | null = null;
const reply = (body: Reply, to: string) => asker?.postMessage(wrap(body), to);

const REPEAT_MS = 400;
let answered = false;

/**
 * Answers the site, and closes once the site says it heard. A phone may have
 * paused the site or be loading it again, so the answer is repeated until then.
 */
function finish(body: Reply, said = 'Done') {
  const to = site;
  if (answered || !to) return;
  answered = true;
  const leave = () => {
    reply(body, to);
    window.close();
  };
  reply(body, to);
  setInterval(() => reply(body, to), REPEAT_MS);
  show(card(title(said), p('Go back to Pokter to carry on. This window closes by itself when Pokter has the answer.')), [button('Back to Pokter', 'main', leave)]);
}
const cancelled = () => finish({ kind: 'failed', error: toWire(new Refused()) }, 'Cancelled. Nothing was signed');

/** One screen with a button that asks for the passkey. A prompt that was closed leaves the screen up to try again. */
function passkeyScreen(heading: string, body: HTMLElement[], press: string, act: () => Promise<void>, { closed = false, cancel = cancelled }: { closed?: boolean; cancel?: () => void } = {}) {
  const trouble = note('bad');
  const go = button(press, 'main', async () => {
    go.disabled = true;
    trouble.hidden = true;
    try {
      await act();
    } catch (cause) {
      trouble.textContent = cause instanceof NoDeviceKey ? cause.message : devicePasskeyError(cause);
      trouble.hidden = false;
      go.disabled = closed;
    }
  });
  go.disabled = closed;
  show(card(title(heading), ...body, trouble), [button('Cancel', 'plain', cancel), go]);
}

const opened = ({ address, synced }: DeviceWalletRecord) => finish({ kind: 'done', result: { address, synced } satisfies OpenedWallet });

function create() {
  passkeyScreen(
    'Make your passkey wallet',
    [p('Your Face ID, fingerprint or device PIN is the key. Pokter never sees it or keeps it.'), p('Your device may ask twice: once to make the passkey, once to open the wallet.')],
    'Create',
    async () => opened(await createDeviceWallet()),
  );
}

function open() {
  passkeyScreen('Open your passkey wallet', [p('Choose the passkey you made for this wallet. Its name starts with “Pokter wallet”.')], 'Open', async () => opened(await openDeviceWallet()));
}

/** What this browser knows of the wallet asked for. Without its passkey's id, the person picks the passkey and the address is checked after. */
function recordOf(wallet: Address): DeviceWalletRecord {
  const kept = readRecord();
  return kept?.address.toLowerCase() === wallet.toLowerCase() ? kept : { credentialId: null, address: wallet, synced: null };
}

function showKey(wallet: Address) {
  passkeyScreen(
    'Save your wallet’s key',
    [
      p('With this key you can open the wallet in MetaMask or any other wallet app, even without the passkey. Keep it in a password manager or on paper.'),
      note('watch', 'Anyone who has the key can take everything in this wallet. Never send it to anybody. Pokter will never ask for it.'),
    ],
    'Show the key',
    async () => {
      const key = await revealKey(recordOf(wallet));
      const box = document.createElement('code');
      box.textContent = key;
      const copy = button('Copy', 'plain', async () => {
        await navigator.clipboard.writeText(key);
        copy.textContent = 'Copied';
      });
      show(card(title('Your wallet’s key'), box, note('watch', 'Pokter does not have this key and cannot show it to you later without your passkey.')), [copy, button('Done', 'main', () => finish({ kind: 'done', result: null }))]);
    },
  );
}

async function sign({ wallet, chainId, method, params }: Extract<Ask, { kind: 'sign' }>) {
  const limits = spendingLimits(() => localStorage);
  const provider = createDeviceProvider({
    address: () => wallet,
    ask: askToSign,
    client: deviceClient,
    chains: DEVICE_WALLET_CHAINS,
    jobToken: (chain, calls) => jobTokenOf(chain, CONTRACTS[chain].commerce, calls),
    contracts: (chain) => CONTRACTS[chain],
    limits,
    onSending: (hash) => site && reply({ kind: 'sending', hash }, site),
  });
  showRequestsOn((waiting) => (waiting ? approval(waiting) : show(card(title('One moment'), p('Working on it…')))));

  function approval({ id, request }: Waiting) {
    const said = approvalView(request, CONTRACTS[request.chainId], wallet, limits.standing(wallet, request.chainId));
    passkeyScreen(
      said.title,
      [
        ...said.lines.map(p),
        ...(said.known ? [] : [note('watch', 'Check this one carefully. It is not something Pokter usually asks for. If you did not start it, press Cancel.')]),
        facts([...said.rows, { label: 'Asked by', value: new URL(site!).host }]),
        ...(said.tooLow ? [note('watch', `${said.tooLow.title}. ${said.tooLow.body}`)] : []),
      ],
      'Approve',
      () => approve(id, () => unlock(recordOf(wallet))),
      { closed: said.tooLow !== null, cancel: () => refuse(id) },
    );
  }

  try {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: `0x${chainId.toString(16)}` }] });
    finish({ kind: 'done', result: await provider.request({ method, params }) });
  } catch (error) {
    finish({ kind: 'failed', error: toWire(error) }, 'Stopped');
  }
}

/** One ask for the life of the window, and only from the page that opened it. */
function hear({ origin, source, data }: MessageEvent) {
  if (source !== asker || !SITES.includes(origin)) return;
  if (answered && origin === site && isHeard(data)) return window.close();
  if (site) return;
  const ask = readAsk(data);
  if (!ask) return;
  site = origin;
  if (ask.kind === 'create') create();
  else if (ask.kind === 'open') open();
  else if (ask.kind === 'key') showKey(ask.wallet);
  else void sign(ask);
}

document.getElementById('host')!.textContent = location.host;

if (asker) {
  show(card(title('One moment'), p('Getting what Pokter asks for…')));
  window.addEventListener('message', hear);
  /* A browser delivers this only to a window showing the site named, so any other page that opened this one hears nothing. */
  for (const one of SITES) reply({ kind: 'ready' }, one);
} else {
  show(card(title('This is where Pokter wallets approve payments'), p('There is nothing to do here by itself. When you pay with a passkey wallet, Pokter opens this page and shows you what you are approving.')));
}
