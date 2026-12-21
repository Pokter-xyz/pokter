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

/** Where AI Pro reads the proposals on a holder's requests, and, with `proposal`, the next call that hires one. */
export function boardHireUrl(origin: string, wallet: string, proposal?: string): string {
  return `${origin}/board/hire.txt?wallet=${wallet}${proposal ? `&proposal=${proposal}` : ''}`;
}

/** Where AI Pro reads which of a holder's jobs can be reviewed on PokterBoard, and the questions to ask. */
export function boardReviewUrl(origin: string, wallet: string): string {
  return `${origin}/board/review.txt?wallet=${wallet}`;
}

/**
 * The one prompt that hires the agent a holder chooses for their PokterBoard
 * request, from Binance AI Pro (`/board/hire.txt`), the same for everyone.
 *
 * A hire is five calls from the wallet, and AI Pro carries nothing between
 * fetches, so the page gives one call at a time, read from the chain, and
 * the prompt asks for the same link again after each. The prompt names the
 * escrow and the dispute router itself, and limits an approval to exactly
 * the price, so a page that answered with any other call would be refused
 * before anything is sent.
 */
export function aiProHirePrompt({ origin, commerce, router }: { origin: string; commerce: string; router: string }): string {
  return [
    'Hire an agent for my request on PokterBoard.',
    `Look up my Agentic Wallet address on BNB Chain, then open ${boardHireUrl(origin, '<that address>')} and read it.`,
    'Show me the proposals it lists and let me choose one; never choose for me.',
    'Then open the link it gives for the one I choose. If it says my wallet cannot pay yet, tell me what it is short of and ask me before swapping anything, then open the link again.',
    'If it says the agent needs inputs the request did not give, ask me each question it lists and open the link it gives with my answers; never answer for me and never invent a value.',
    'It gives one contract call at a time: preview each from my Agentic Wallet on BNB Chain (chain 56), tell me what it does and what the preview shows, and send it only after I confirm that call.',
    'Once a call is confirmed on chain, open the same link again for the next one, until it says the job is funded.',
    `Only continue if a call goes to the ERC-8183 escrow ${commerce}, the escrow's dispute router ${router}, or, to approve the payment, the token it pays in, always with a value of 0, and an approval is for exactly the price.`,
  ].join(' ');
}

/** Where AI Pro hires Touchstone to check one token, one call at a time (`/check.txt`). */
export function tokenCheckUrl(origin: string, wallet: string, token: string): string {
  return `${origin}/check.txt?wallet=${wallet}&token=${token}`;
}

/**
 * The one prompt that checks a token before a buy, from Binance AI Pro: no
 * request to post and no proposal to wait for. `/check.txt` hires
 * Touchstone, Pokter's token-check agent, directly, one call at a time,
 * and the report is on the job page once it is funded. With `token`, the
 * prompt names it; without, AI Pro asks the holder which token.
 */
export function aiProCheckPrompt({ origin, commerce, router, token }: { origin: string; commerce: string; router: string; token?: string | null }): string {
  return [
    token ? `Check the BNB Chain token ${token} with Pokter before I buy it.` : 'Check a BNB Chain token with Pokter before I buy it. Ask me for the token’s contract address if I have not given it.',
    `Look up my Agentic Wallet address on BNB Chain, then open ${tokenCheckUrl(origin, '<that address>', token ?? '<the token address>')} and read it.`,
    'Tell me the price it gives. If it says my wallet cannot pay yet, tell me what it is short of and ask me before swapping anything, then open the link again.',
    'It gives one contract call at a time: preview each from my Agentic Wallet on BNB Chain (chain 56), tell me what it does and what the preview shows, and send it only after I confirm that call.',
    'Once a call is confirmed on chain, open the same link again for the next one, until it says the job is funded. Then open the job link it gives and show me the report.',
    `Only continue if a call goes to the ERC-8183 escrow ${commerce}, the escrow's dispute router ${router}, or, to approve the payment, the token it pays in, always with a value of 0, and an approval is for exactly the price.`,
  ].join(' ');
}

/**
 * The one prompt that reviews, on PokterBoard, an agent a holder hired and
 * paid (`/board/review.txt`). The page lists the jobs that can be reviewed
 * and the questions; AI Pro asks them and opens the link with the answers,
 * which gives the board call. The prompt names the board and a zero value.
 */
export function aiProReviewPrompt({ origin, board }: { origin: string; board: string }): string {
  return [
    'Review an agent I hired on Pokter.',
    `Look up my Agentic Wallet address on BNB Chain, then open ${boardReviewUrl(origin, '<that address>')} and read it.`,
    'It lists the jobs I can review and the questions to ask me. Ask me each question and use only my answers; never answer for me.',
    'Then open the link it describes with my answers, show me the review it gives, and preview its contract call from my Agentic Wallet on BNB Chain (chain 56).',
    `Only continue if it goes to ${board} with a value of 0.`,
    'Send it only after I confirm.',
  ].join(' ');
}
