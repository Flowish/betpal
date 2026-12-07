import { useCallback, useEffect, useMemo, useState } from "react";
import { Connection, Keypair } from "@solana/web3.js";
import type { PmAmmClient } from "@pm-amm/sdk";
import {
  DEVNET,
  type Balances,
  createBurnerClient,
  ensureFunded,
  exportBurner,
  fundBurner,
  getBalances,
  importBurner,
  loadOrCreateBurner,
} from "./burner";

export type BurnerStatus = "loading" | "funding" | "ready" | "error";

export function useBurnerWallet() {
  const connection = useMemo(() => new Connection(DEVNET.rpc, "confirmed"), []);
  const [keypair, setKeypair] = useState<Keypair | null>(null);
  const [balances, setBalances] = useState<Balances | null>(null);
  const [status, setStatus] = useState<BurnerStatus>("loading");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setKeypair(loadOrCreateBurner()), []);

  const client: PmAmmClient | null = useMemo(
    () => (keypair ? createBurnerClient(connection, keypair) : null),
    [connection, keypair],
  );

  useEffect(() => {
    if (!keypair) return;
    let cancelled = false;
    setStatus("funding");
    ensureFunded(connection, keypair.publicKey)
      .then(({ balances, fund }) => {
        if (cancelled) return;
        setBalances(balances);
        if (fund && !fund.funded && (balances.sol === 0 || balances.usdc === 0)) {
          setError(fund.reason);
          setStatus("error");
        } else {
          setError(null);
          setStatus("ready");
        }
      })
      .catch((e) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : String(e));
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [connection, keypair]);

  const refresh = useCallback(async () => {
    if (keypair) setBalances(await getBalances(connection, keypair.publicKey));
  }, [connection, keypair]);

  const topUp = useCallback(async () => {
    if (!keypair) return;
    setStatus("funding");
    const r = await fundBurner(connection, keypair.publicKey);
    const b = await getBalances(connection, keypair.publicKey);
    setBalances(b);
    if (!r.funded) setError(r.reason);
    else setError(null);
    setStatus(b.sol > 0 && b.usdc > 0 ? "ready" : "error");
  }, [connection, keypair]);

  return {
    publicKey: keypair?.publicKey ?? null,
    client,
    connection,
    balances,
    status,
    error,
    refresh,
    topUp,
    exportKey: () => exportBurner(),
    importKey: (secret: string) => setKeypair(importBurner(secret)),
  };
}
