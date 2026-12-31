'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

import { ConnectSheet } from './connect/ConnectSheet';

interface ConnectContextValue {
  /**
   * Opens the sign-in sheet. `reason` says why, in the person's terms.
   * `passkeyUnavailable`, when set, is why a passkey wallet cannot do what is
   * being connected for (a hire in a token it cannot fund): the option is
   * shown disabled with that reason, before anyone creates one.
   */
  openConnect: (reason?: string, options?: { passkeyUnavailable?: string }) => void;
}

const ConnectContext = createContext<ConnectContextValue>({ openConnect: () => {} });

export function useConnect() {
  return useContext(ConnectContext);
}

/**
 * The single place a wallet gets connected. Any page asks for it with
 * `openConnect('to hire this agent')` at the moment a wallet is actually
 * needed; browsing never does.
 */
export function ConnectProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState(0);
  const [reason, setReason] = useState<string | null>(null);
  const [passkeyUnavailable, setPasskeyUnavailable] = useState<string | null>(null);
  const openConnect = useCallback((why?: string, options?: { passkeyUnavailable?: string }) => {
    setReason(why ?? null);
    setPasskeyUnavailable(options?.passkeyUnavailable ?? null);
    setSession((n) => n + 1);
    setOpen(true);
  }, []);
  const value = useMemo(() => ({ openConnect }), [openConnect]);
  const close = useCallback(() => setOpen(false), []);
  const reopen = useCallback(() => setOpen(true), []);
  return (
    <ConnectContext.Provider value={value}>
      {children}
      <ConnectSheet key={session} open={open} reason={reason} passkeyUnavailable={passkeyUnavailable} onClose={close} onReopen={reopen} />
    </ConnectContext.Provider>
  );
}
