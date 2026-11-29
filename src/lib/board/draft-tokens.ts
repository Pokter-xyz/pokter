import type { Address } from 'viem';

/**
 * The BNB Chain tokens a request Pokter drafts for PokterBoard may ask
 * about: well-known BEP-20 tokens on BNB Chain mainnet, each named by its
 * contract, never by a symbol alone.
 *
 * Every draft is a token-safety check of exactly one of these, so Touchstone,
 * Pokter's token-check agent, can answer it (it checks one ERC-20 a hire,
 * found by its address in the brief). None is a stablecoin: a check of USDT
 * asks nothing anyone is about to buy.
 *
 * Read from the chain rather than typed from memory: on 29 November 2026, at
 * block 136334327, each address had contract code and answered `symbol()`
 * with the symbol below and `decimals()` with the decimals below
 * (`readTokenContract`), and each had a PancakeSwap v2 pair with WBNB
 * holding at least 5 WBNB, the pool Touchstone measures. Candidates with a
 * thinner pool were left out, because Touchstone's answer on them would be
 * mostly about the pool. `scripts/board-draft-tokens-check.mts` reads them
 * all again.
 */
export interface DraftToken {
  /** As the contract's `symbol()` returns it. */
  symbol: string;
  /** Checksummed. */
  address: Address;
  /** As the contract's `decimals()` returns it. */
  decimals: number;
}

export const DRAFT_TOKENS_VERIFIED_AT = { chainId: 56, block: 136334327, date: '2026-11-29' } as const;

export const DRAFT_TOKENS: readonly DraftToken[] = [
  { symbol: 'Cake', address: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82', decimals: 18 },
  { symbol: 'ETH', address: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8', decimals: 18 },
  { symbol: 'BTCB', address: '0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c', decimals: 18 },
  { symbol: 'XRP', address: '0x1D2F0da169ceB9fC7B3144628dB156f3F6c60dBE', decimals: 18 },
  { symbol: 'ADA', address: '0x3EE2200Efb3400fAbB9AacF31297cBdD1d435D47', decimals: 18 },
  { symbol: 'DOGE', address: '0xbA2aE424d960c26247Dd6c32edC70B295c744C43', decimals: 8 },
  { symbol: 'DOT', address: '0x7083609fCE4d1d8Dc0C979AAb8c869Ea2C873402', decimals: 18 },
  { symbol: 'LINK', address: '0xF8A0BF9cF54Bb92F17374d9e9A321E6a111a51bD', decimals: 18 },
  { symbol: 'UNI', address: '0xBf5140A22578168FD562DCcF235E5D43A02ce9B1', decimals: 18 },
  { symbol: 'LTC', address: '0x4338665CBB7B2485A8855A139b75D5e34AB0DB94', decimals: 18 },
  { symbol: 'AVAX', address: '0x1CE0c2827e2eF14D5C4f29a091d735A204794041', decimals: 18 },
  { symbol: 'FIL', address: '0x0D8Ce2A99Bb6e3B7Db580eD848240e4a0F9aE153', decimals: 18 },
  { symbol: 'TWT', address: '0x4B0F1812e5Df2A09796481Ff14017e6005508003', decimals: 18 },
  { symbol: 'XVS', address: '0xcF6BB5389c92Bdda8a3747Ddb454cB7a64626C63', decimals: 18 },
  { symbol: 'ALPACA', address: '0x8F0528cE5eF7B51152A59745bEfDD91D97091d2F', decimals: 18 },
  { symbol: 'SFP', address: '0xD41FDb03Ba84762dD66a0af1a6C8540FF1ba5dfb', decimals: 18 },
  { symbol: 'C98', address: '0xaEC945e04baF28b135Fa7c640f624f8D90F1C3a6', decimals: 18 },
  { symbol: 'FLOKI', address: '0xfb5B838b6cfEEdC2873aB27866079AC55363D37E', decimals: 9 },
  { symbol: 'SHIB', address: '0x2859e4544C4bB03966803b044A93563Bd2D0DD4D', decimals: 18 },
  { symbol: 'INJ', address: '0xa2B726B1145A4773F68593CF171187d8EBe4d495', decimals: 18 },
  { symbol: 'BAND', address: '0xAD6cAEb32CD2c308980a548bD0Bc5AA4306c6c18', decimals: 18 },
  { symbol: 'AXS', address: '0x715D400F88C167884bbCc41C5FeA407ed4D2f8A0', decimals: 18 },
  { symbol: 'SXP', address: '0x47BEAd2563dCBf3bF2c9407fEa4dC236fAbA485A', decimals: 18 },
  { symbol: 'FET', address: '0x031b41e504677879370e9DBcF937283A8691Fa7f', decimals: 18 },
  { symbol: 'ZIL', address: '0xb86AbCb37C3A4B64f74f59301AFF131a1BEcC787', decimals: 12 },
  { symbol: 'EOS', address: '0x56b6fB708fC5732DEC1Afc8D8556423A2EDcCbD6', decimals: 18 },
  { symbol: 'NEAR', address: '0x1Fa4a73a3F0133f0025378af00236f3aBDEE5D63', decimals: 18 },
  { symbol: 'BabyDoge', address: '0xc748673057861a797275CD8A068AbB95A902e8de', decimals: 9 },
  { symbol: 'ALICE', address: '0xAC51066d7bEC65Dc4589368da368b212745d63E8', decimals: 6 },
  { symbol: 'TKO', address: '0x9f589e3eabe42ebC94A44727b3f3531C0c877809', decimals: 18 },
];
