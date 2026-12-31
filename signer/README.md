# The signing page

A small page at an address of its own (`sign.pokter.xyz`) that makes a passkey wallet, shows each payment and signs it. The site opens it in a window, asks one thing and gets one answer.

It exists because a passkey belongs to a web address. A passkey made for `pokter.xyz` gives its secret to any script on `pokter.xyz`, or on any address under it. One made for `sign.pokter.xyz` is refused to them by the browser.

## What it does

- Shows every request in its own words, from its own reading of the call and the chain. It takes nothing on the site's word but the request itself.
- Keeps the daily limit (`src/lib/wallet/device/spending.ts`), where the site cannot reset it.
- Never sends the key anywhere. "Save the key" shows it on this page only.
- Answers only the sites it was built for, and only the window that opened it.
- Repeats its answer until the site says it heard, because a phone may pause or reload the site behind this window.

## Files

| File | What it is |
| --- | --- |
| `page.ts` | The page: one ask, one screen, one answer |
| `dom.ts`, `style.css`, `page.html` | How it looks. No framework |
| `contracts.ts` | The contracts it names in words |
| `build.mts` | Makes one HTML file and the headers to serve it with |
| `serve.mjs` | Serves that file and nothing else. No dependencies |

It also uses `src/lib/wallet/device`: the key (`derive.ts`, `ceremony.ts`), the words (`describe.ts`), the limit (`spending.ts`), the signing (`provider.ts`) and the messages (`signer/protocol.ts`).

## Build and run

```bash
npm run build:signer
```

```bash
node signer/serve.mjs
```

The same source always builds the same file, and the build prints its SHA-256.

## Rules for its address

- Serve nothing else there. Any page on that address can ask for the passkeys.
- Never answer `/.well-known/webauthn`. That is how an address lets other sites use its passkeys.
- The address can never change. A wallet's passkey works only where it was made.

## Before it signs on BNB Chain

It signs on BNB Testnet only; `src/lib/wallet/device/chains.ts` refuses BNB Chain. Opening it needs an outside security review, and wallets made on `pokter.xyz` before this page must stay on testnet.
