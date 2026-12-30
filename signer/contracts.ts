import { getAddress } from 'viem';

import { PANCAKE_V3_SWAP_ROUTER } from '@/lib/pancakeswap/swap';
import type { KnownContracts } from '@/lib/wallet/device/describe';

/*
 * The contracts this page names in words. Written out so the page carries no
 * SDK for a reviewer to read through; `tests/signer-page.test.mts` holds them
 * equal to the ones the site uses.
 */
export const CONTRACTS: Readonly<Record<number, KnownContracts>> = {
  56: {
    commerce: getAddress('0xEa4DAa3100A767e86FDed867729ae7446476EBA6'),
    router: getAddress('0x51895229E12F9876011789B04f8698af06cCD6DA'),
    policy: getAddress('0x9C01845705b3078Aa2e8cfF7520a6376FD766dE5'),
    registry: getAddress('0x8004A169FB4a3325136EB29fA0ceB6D2e539a432'),
    reviews: getAddress('0x8004BAa17C55a88189AE136b182e5fdA19dE9b63'),
    swap: PANCAKE_V3_SWAP_ROUTER,
  },
  97: {
    commerce: getAddress('0xa206c0517B6371C6638CD9e4a42Cc9f02A33B0DE'),
    router: getAddress('0xD7d36D66d2F1B608A0F943f722D27e3744f66F25'),
    policy: getAddress('0xd6a4217588F6B1F5657a92A3e94E6422aD771cEA'),
    registry: getAddress('0x8004A818BFB912233c491871b3d84c89A494BD9e'),
    reviews: getAddress('0x8004B663056A597Dffe9eCcC1965A193B7388713'),
    swap: PANCAKE_V3_SWAP_ROUTER,
  },
};
