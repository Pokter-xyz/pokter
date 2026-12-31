'use client';

import { useQuery } from '@tanstack/react-query';
import { formatEther, formatUnits, type Address } from 'viem';
import { useAccount, useConnect, useDisconnect } from 'wagmi';

import { displaySymbol, knownTokens, offeredTokens } from '@/lib/network/tokens';
import { useActiveWallet } from '@/lib/wallet/active';
import { ESCROW_CHAIN, walletConnectConfigured } from '@/lib/wallet/config';
import { defaultEscrowChain } from '@/lib/network/escrow';
import { walletActionError } from '@/lib/wallet/errors';
import { externalBalances, hasInjectedWallet } from '@/lib/wallet/external';
import { walletClient } from '@/lib/wallet/passkey';
import { passkeyActionChains } from '@/lib/wallet/passkey-networks';
import { DEVICE_WALLET_CHAINS, DEVICE_WALLET_ID } from '@/lib/wallet/device/chains';
import { readRecord } from '@/lib/wallet/device/record';
import { choosePasskeyChain, usePasskeyViewChain } from '@/lib/wallet/passkey-view';
import { balanceScope, selectableChains, switchAllowed } from '@/lib/wallet/balance-scope';
import { usePasskeyWallet } from '@/lib/wallet/PasskeyProvider';
import { useHydrated } from '@/lib/ui/use-hydrated';
import { useLiveSwitchChain } from '@/lib/wallet/use-live-switch-chain';

/**
 * One offered payment token's balance. The decimals are the registry's, read
 * from the contract once and recorded — never a literal 18, which is wrong
 * for a six-decimal token by a factor of 10^12.
 */
export interface TokenBalance {
  address: Address;
  /** As the product writes it: "$U", "USDT". */
  symbol: string;
  decimals: number;
  /** Whether this is the escrow default ($U) on the chain. */
  isDefault: boolean;
  raw: bigint | null;
  /** As a decimal number, for display only. */
  amount: number | null;
}

/** A wallet installed in this browser. */
export interface BrowserWallet {
  id: string;
  name: string;
  /** The picture it announces, as a data address. */
  icon?: string;
}

export interface WalletBalances {
  /** The escrow default ($U), as a decimal number. Kept for callers that only show $U. */
  payment: number | null;
  /**
   * Every token Pokter offers for a hire on `chainId`, $U first. With only
   * $U offered this is one entry; a USDT balance appears when USDT hiring is
   * on, so a buyer paying in USDT sees what they can spend.
   */
  tokens: TokenBalance[];
  /** Native gas (tBNB / BNB). */
  native: number | null;
  loading: boolean;
  /**
   * The chain these figures were read on, or null when none may be shown.
   *
   * A balance read on a different chain from the one the wallet is on is
   * worse than no balance, because a buyer decides what they can afford by
   * looking at it. Null means show the switch, not a number.
   */
  chainId: number | null;
}

/**
 * Everything the shell needs to know about the person's wallets, in one
 * place: which one signs, its address, its balances, and the connect
 * actions for each kind. Pages never talk to wagmi or the passkey context
 * directly for display; they call this.
 */
export function useWalletState() {
  const hydrated = useHydrated();
  const passkey = usePasskeyWallet();
  const active = useActiveWallet();
  const { address: externalAddress, isConnected, chain, connector } = useAccount();
  const { connect, connectors, isPending: connecting, error: connectError, reset: resetConnect, variables: connectWith } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain, isPending: switching, error: switchError } = useLiveSwitchChain();

  const injectedAvailable = hydrated && Boolean(hasInjectedWallet());
  const injected = injectedAvailable ? (connectors.find((c) => c.id === 'injected') ?? null) : null;
  /*
   * Wallets that announce themselves (EIP-6963), by their own name and
   * picture. wagmi can list one twice when the page hydrates. The nameless
   * `window.ethereum` stands in only when none announces itself.
   */
  const announced = hydrated ? connectors.filter((c, index) => c.type === 'injected' && c.id !== 'injected' && connectors.findIndex((other) => other.id === c.id) === index) : [];
  const browserWallets: BrowserWallet[] = announced.length
    ? announced.map((c) => ({ id: c.id, name: c.name, icon: c.icon?.trim() }))
    : injected ? [{ id: injected.id, name: 'Browser wallet' }] : [];
  const askedOf = connectWith?.connector && 'id' in connectWith.connector ? connectWith.connector : null;
  const walletConnect = connectors.find((c) => c.id === 'walletConnect') ?? null;
  const deviceConnector = connectors.find((c) => c.id === DEVICE_WALLET_ID) ?? null;
  /** The passkey wallet whose key this device makes, when it is the one connected. */
  const device = isConnected && connector?.id === DEVICE_WALLET_ID ? readRecord() : null;

  /* A passkey set up on both networks holds separate balances on each; this is the one shown. */
  const passkeyChain = usePasskeyViewChain(passkey.wallet);
  /* Every token Pokter knows there, not only those offered for hires: a passkey's money can leave only through this page. */
  const passkeyTokens = knownTokens(passkeyChain);

  const passkeyBalances = useQuery({
    queryKey: ['wallet-balances', 'passkey', passkey.wallet?.address, passkeyChain, passkeyTokens.map((t) => t.address).join(',')],
    queryFn: async () => {
      const result = await walletClient().balances({ wallet: passkey.wallet!.address, tokens: passkeyTokens.map((t) => t.address), chainId: passkeyChain });
      /* One entry per requested token, in order. Scaled by the registry's decimals, not the one the contract call returned. */
      const raws = passkeyTokens.map((_, i) => {
        const read = result.tokens?.[i];
        return read && read.ok ? read.raw : null;
      });
      return { native: Number(formatEther(result.native)), raws };
    },
    enabled: active.mode === 'passkey' && Boolean(passkey.wallet),
    refetchInterval: 30_000,
  });

  /*
   * The scope decides whether a figure may be shown at all. Passing
   * `undefined` to `externalBalances` fell back to the configured chain, so
   * a wallet on another network was shown a balance from BNB Chain under a
   * label saying it was the wallet's.
   */
  const scope = balanceScope({ connectedChainId: chain?.id ?? null, connected: isConnected });

  /* The device wallet shows every token Pokter knows, as an Altana passkey does: its tokens are sent out from here. */
  const externalTokens = !scope.readable ? [] : device ? knownTokens(scope.chainId) : offeredTokens(scope.chainId);

  const externalBalance = useQuery({
    // Read on the chain the wallet is on, when hires can be funded there, so a
    // wallet on mainnet shows its mainnet balance rather than its testnet one.
    queryKey: ['wallet-balances', 'external', externalAddress, scope.readable ? scope.chainId : 'unreadable', externalTokens.map((t) => t.address).join(',')],
    queryFn: async () => {
      if (!scope.readable) return null;
      /* One read per offered token; a token whose read fails is shown as unknown, not as zero. */
      const reads = await Promise.all(externalTokens.map((t) => externalBalances(scope.chainId, t.address).catch(() => null)));
      const first = reads.find((r) => r !== null);
      if (!first) return null;
      return { native: Number(formatEther(first.native)), raws: reads.map((r) => (r ? r.payment : null)) };
    },
    enabled: active.mode === 'external' && scope.readable,
    refetchInterval: 30_000,
  });

  const source = active.mode === 'passkey' ? passkeyBalances : active.mode === 'external' ? externalBalance : null;
  /*
   * A passkey account has no "current network" an injected wallet would
   * report: its balances are read on the network chosen among those it acts
   * on (`usePasskeyViewChain`), never on what a browser wallet points at.
   */
  const balanceChainId = active.mode === 'passkey' ? passkeyChain : scope.readable ? scope.chainId : null;
  const tokenList = active.mode === 'passkey' ? passkeyTokens : externalTokens;
  const raws = source?.data?.raws ?? [];
  const tokens: TokenBalance[] = balanceChainId === null ? [] : tokenList.map((t, i) => {
    const raw = raws[i] ?? null;
    return { address: t.address, symbol: displaySymbol(t), decimals: t.decimals, isDefault: t.offered, raw, amount: raw === null ? null : Number(formatUnits(raw, t.decimals)) };
  });
  const balances: WalletBalances = {
    payment: tokens.find((t) => t.isDefault)?.amount ?? null,
    tokens,
    native: source?.data?.native ?? null,
    loading: Boolean(source?.isLoading),
    /** Null when no figure may be shown: the caller offers the switch instead. */
    chainId: balanceChainId,
  };

  return {
    hydrated,
    ready: hydrated && passkey.ready,
    mode: active.mode,
    address: active.address,
    /** A browser wallet is connected on another network. */
    wrongChain: active.wrongChain,
    externalConnected: isConnected,
    externalAddress: externalAddress ?? null,
    externalChainName: chain?.name ?? null,
    connectorName: connector?.name ?? null,
    escrowChain: ESCROW_CHAIN,
    balances,
    refreshBalances: () => void source?.refetch(),
    passkey,
    /** The wallets in this browser, ready to connect. */
    browserWallets,
    /** The browser wallet last pressed, while it is asked and after it refused. */
    asked: askedOf?.type === 'injected' ? { id: askedOf.id, name: askedOf.id === 'injected' ? 'your wallet' : askedOf.name, icon: askedOf.icon?.trim() } : null,
    walletConnectAvailable: hydrated && walletConnectConfigured && Boolean(walletConnect),
    connecting,
    connectError: connectError?.message ?? null,
    resetConnect,
    /*
     * Connecting leaves the wallet on the chain it is already on.
     *
     * Both calls used to pass `ESCROW_CHAIN.id`, so connecting moved the
     * wallet to the one chain `NEXT_PUBLIC_ALTANA_NETWORK` names — testnet
     * in production. A wallet sitting on BNB Chain mainnet was switched off
     * it by the act of connecting, before the person had asked for
     * anything, and a request written afterwards was a testnet request.
     * `selectableChains` already removed that assumption from switching;
     * this is the same assumption left behind in connecting.
     *
     * Nothing downstream needs the pinning: `balanceScope` reports a wallet
     * on any other chain as `off-escrow-chain` and the shell offers the
     * switch, and every action that needs a particular chain (funding a
     * hire, posting or reviewing on the board, x402) switches to it itself.
     */
    connectWallet: (id: string) => {
      const connector = connectors.find((c) => c.id === id);
      if (connector) connect({ connector });
    },
    connectWalletConnect: () => walletConnect && connect({ connector: walletConnect }),
    /** Null unless the connected wallet is the passkey wallet whose key this device makes. */
    device,
    connectDevice: () => deviceConnector && connect({ connector: deviceConnector }),
    switching,
    switchError: switchError ? walletActionError(switchError, 'The network switch') : null,
    /*
     * For a wallet on a network no hire settles on. The default escrow chain
     * (mainnet once it is open), named by the same value the button reads,
     * so the label and the switch cannot disagree.
     */
    defaultChain: defaultEscrowChain(),
    switchToDefaultChain: () => switchChain({ chainId: defaultEscrowChain() }),
    /** The networks a hire can settle on, offered as a choice. */
    escrowChains: selectableChains(),
    /** The networks the passkey wallet acts on; more than one only once a second is opened. */
    passkeyChains: passkeyActionChains(passkey.wallet),
    choosePasskeyChain,
    /*
     * An explicit choice, refused for a chain no hire could settle on. The
     * wallet still has to accept it: a selection here is a request, and
     * `switching`/`switchError` report what the wallet actually did.
     */
    switchToChain: (chainId: number) => {
      if (!switchAllowed(chainId)) return;
      switchChain({ chainId: chainId as 56 | 97 });
    },
    /*
     * The networks the wallet in use can be moved between, and the move. A
     * passkey has no wallet app to ask: choosing changes which of its own
     * networks is shown.
     */
    networks: active.mode === 'passkey' ? passkeyActionChains(passkey.wallet) : device ? DEVICE_WALLET_CHAINS : selectableChains(),
    moveToNetwork: (chainId: 56 | 97) => {
      if (active.mode === 'passkey') choosePasskeyChain(chainId);
      else if (switchAllowed(chainId)) switchChain({ chainId });
    },
    disconnectExternal: () => disconnect(),
  };
}

export type WalletState = ReturnType<typeof useWalletState>;
