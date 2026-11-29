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
