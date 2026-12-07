/**
 * Devnet burner wallet, adapted from the pm-AMM burner wallet kit
 * (github.com/sparkfun-labs/pm-amm/tree/main/examples/burner-wallet, MIT).
 * Changes: own storage key, faucet role "builder" (a bet creator has to pay
 * rent for the vault and its market, which the 0.02 SOL "player" drip does not cover).
 *
 * DEVNET ONLY: the secret key lives in localStorage. Play money only.
 */
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  Transaction,
  VersionedTransaction,
} from "@solana/web3.js";
import { AnchorProvider } from "@anchor-lang/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient } from "@pm-amm/sdk";
import bs58 from "bs58";

export const DEVNET = {
  rpc: "https://api.devnet.solana.com",
  programId: new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"),
  usdcMint: new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"), // mUSDC, 6 dp
  faucetUrl: "https://pm-amm-devnet.vercel.app/api/faucet",
};

export const STORAGE_KEY = "betpal-burner";

function store(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

let memoryKey: string | null = null;

export function loadOrCreateBurner(): Keypair {
  const saved = store()?.getItem(STORAGE_KEY) ?? memoryKey;
  if (saved) {
    try {
      return Keypair.fromSecretKey(bs58.decode(saved));
    } catch {
      /* corrupted: replace */
    }
  }
  const kp = Keypair.generate();
  memoryKey = bs58.encode(kp.secretKey);
  try {
    store()?.setItem(STORAGE_KEY, memoryKey);
  } catch {
    /* storage blocked: keep in memory */
  }
  return kp;
}

export function exportBurner(): string | null {
  return store()?.getItem(STORAGE_KEY) ?? memoryKey;
}

export function importBurner(secretBase58: string): Keypair {
  const kp = Keypair.fromSecretKey(bs58.decode(secretBase58.trim()));
  memoryKey = bs58.encode(kp.secretKey);
  try {
    store()?.setItem(STORAGE_KEY, memoryKey);
  } catch {
    /* ignore */
  }
  return kp;
}

export interface Balances {
  sol: number;
  usdc: number;
}

export async function getBalances(connection: Connection, owner: PublicKey): Promise<Balances> {
  const ata = getAssociatedTokenAddressSync(DEVNET.usdcMint, owner);
  const [lamports, usdc] = await Promise.all([
    connection.getBalance(owner),
    connection
      .getTokenAccountBalance(ata)
      .then((b) => Number(b.value.uiAmount ?? 0))
      .catch(() => 0),
  ]);
  return { sol: lamports / LAMPORTS_PER_SOL, usdc };
}

export type FundResult =
  | { funded: true; signature: string; usdc: number; sol: number }
  | { funded: false; reason: string; retryAfterSecs?: number };

// The faucet pays its SOL drip from the mUSDC mint authority and keeps a 2 SOL reserve.
// When the 0.2 SOL "builder" drip would dip into that reserve it is skipped entirely,
// so fall back to the 0.02 SOL "player" drip, which still covers joining a bet.
const FAUCET_AUTHORITY = new PublicKey("EftrgEw3B744jSihxjrWcX7pW7Y6WTxBJw7RhrGbU2vi");

async function pickRole(connection: Connection): Promise<"builder" | "player"> {
  try {
    const lamports = await connection.getBalance(FAUCET_AUTHORITY);
    return lamports - 0.2 * LAMPORTS_PER_SOL >= 2 * LAMPORTS_PER_SOL ? "builder" : "player";
  } catch {
    return "player";
  }
}

export async function fundBurner(connection: Connection, owner: PublicKey): Promise<FundResult> {
  try {
    const role = await pickRole(connection);
    const res = await fetch(DEVNET.faucetUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: owner.toBase58(), role }),
    });
    const body = await res.json();
    if (!res.ok) {
      const retry = Number(res.headers.get("Retry-After")) || undefined;
      return { funded: false, reason: body.error ?? `faucet ${res.status}`, retryAfterSecs: retry };
    }
    await connection.confirmTransaction(body.signature, "confirmed");
    return { funded: true, signature: body.signature, usdc: body.amount, sol: body.sol ?? 0 };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { funded: false, reason: `faucet unreachable (${msg})` };
  }
}

export const LOW = { sol: 0.01, usdc: 10 };

export async function ensureFunded(connection: Connection, owner: PublicKey) {
  const before = await getBalances(connection, owner);
  if (before.sol >= LOW.sol && before.usdc >= LOW.usdc) return { balances: before, fund: null };
  const fund = await fundBurner(connection, owner);
  return { balances: fund.funded ? await getBalances(connection, owner) : before, fund };
}

export function keypairWallet(kp: Keypair) {
  const sign = <T extends Transaction | VersionedTransaction>(tx: T): T => {
    if (tx instanceof VersionedTransaction) tx.sign([kp]);
    else tx.partialSign(kp);
    return tx;
  };
  return {
    publicKey: kp.publicKey,
    payer: kp,
    signTransaction: async <T extends Transaction | VersionedTransaction>(tx: T) => sign(tx),
    signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]) => txs.map(sign),
  };
}

export function createBurnerClient(connection: Connection, kp: Keypair): PmAmmClient {
  const provider = new AnchorProvider(connection, keypairWallet(kp), { commitment: "confirmed" });
  return PmAmmClient.fromProvider(provider, DEVNET.programId, DEVNET.usdcMint);
}

export function readOnlyClient(connection: Connection): PmAmmClient {
  return PmAmmClient.readOnly(connection, DEVNET.programId, DEVNET.usdcMint);
}
