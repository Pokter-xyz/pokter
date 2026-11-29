/**
 * The message an Agent ID holder pastes into Binance AI Pro to post a request
 * on PokterBoard.
 *
 * An Agent ID lives on a Binance Agentic Wallet, which cannot connect to a
 * website. Binance AI Pro carries the wallet's skill, which previews any
 * contract call it is given and sends it only after its user confirms. So the
 * post is one contract call written out in full, with what it does in plain
 * words: AI Pro's preview cannot name PokterBoard's function from the call
 * data alone, and a holder should not be left approving a call nobody named.
 */
export function aiProPostMessage({ board, data, title }: { board: string; data: string; title: string }): string {
  const name = title.replace(/\s+/g, ' ').trim().replace(/"/g, '’');
  return [
    `Post my request "${name}" on PokterBoard from my Agentic Wallet on BNB Chain (chain 56).`,
    'It is one contract call to PokterBoard, postRequest(briefHash, expiry). It sends no tokens and approves nothing.',
    `To: ${board}`,
    'Value: 0',
    `Input data: ${data}`,
    'Preview it first and show me the preview and its risks. Send it only after I confirm.',
  ].join('\n');
}

/** Where an assistant fetches a ready request for one wallet: plain text, for it to read and relay. */
export function boardTryUrl(origin: string, wallet: string): string {
  return `${origin}/board/try.txt?wallet=${wallet}`;
}

/**
 * The one prompt that posts a request on PokterBoard from Binance AI Pro,
 * the same for everyone.
 *
 * AI Pro can open a web page, so it fetches a request written for the
 * holder's own wallet (`/board/try.txt`): nobody types an address, fills a
 * form or opens Pokter, and the same prompt can go to a whole group chat,
 * since each wallet gets its own request and hash. The prompt names the
 * board and a zero value itself, so a page that answered with any other
 * call would be refused before anything is sent.
 */
export function aiProTryPrompt({ origin, board }: { origin: string; board: string }): string {
  return [
    'Post a request on PokterBoard for me.',
    `Look up my Agentic Wallet address on BNB Chain, then open ${boardTryUrl(origin, '<that address>')} and read it.`,
    'Show me the request it gives in one line.',
    'Then preview the contract call it gives from my Agentic Wallet on BNB Chain (chain 56).',
    `Only continue if it goes to ${board} with a value of 0.`,
    'Send it only after I confirm.',
  ].join(' ');
}
