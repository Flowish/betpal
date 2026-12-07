import type { PublicKey } from "@solana/web3.js";
import type { PmAmmClient } from "@pm-amm/sdk";
import { mapAnchorError } from "@pm-amm/sdk";
import { estimateSwapOutput, i80f48ToNumber, priceFromReserves } from "@pm-amm/sdk/math";

type Bn = { toNumber(): number; toString(): string };

export interface BetView {
  pda: string;
  name: string;
  authority: string;
  resolver: string;
  commitEndTs: number;
  marketEndTs: number;
  voidGraceSecs: number;
  yes: number; // mUSDC staked on YES
  no: number;
  minTotal: number;
  commitCount: number;
  launched: boolean;
  refunding: boolean;
  settled: boolean;
  voided: boolean;
  winningSide: 0 | 1 | 2;
  priceBps: number;
  effectiveLpBps: number;
  payoutPool: number;
  market: PublicKey | null;
}

export const micro = (bn: Bn) => Number(bn.toString()) / 1e6;

export function decodeName(bytes: number[]): string {
  const end = bytes.indexOf(0);
  return new TextDecoder().decode(new Uint8Array(end === -1 ? bytes : bytes.slice(0, end))).trim();
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function toView(pda: PublicKey, v: any): BetView {
  return {
    pda: pda.toBase58(),
    name: decodeName(v.name as number[]),
    authority: v.authority.toBase58(),
    resolver: v.resolver.toBase58(),
    commitEndTs: v.commitEndTs.toNumber(),
    marketEndTs: v.marketEndTs.toNumber(),
    voidGraceSecs: v.voidGraceSecs.toNumber(),
    yes: micro(v.yesTotal),
    no: micro(v.noTotal),
    minTotal: micro(v.minTotal),
    commitCount: v.commitCount,
    launched: v.launched,
    refunding: v.refunding,
    settled: v.settled,
    voided: v.voided,
    winningSide: v.winningSide,
    priceBps: v.priceBps,
    effectiveLpBps: v.effectiveLpBps,
    payoutPool: micro(v.payoutPool),
    market: v.launched ? v.market : null,
  };
}

export type Phase =
  | "joining" // before commitEndTs
  | "ready-to-lock" // joining over, can be launched
  | "refund" // can never launch
  | "live" // market open, waiting for the outcome
  | "awaiting-result" // market ended, resolver must call it
  | "awaiting-settle" // resolved, anyone can settle
  | "settled"
  | "voided"
  | "can-void";

export function phaseOf(b: BetView, marketResolved: boolean, nowSecs: number): Phase {
  if (b.voided) return "voided";
  if (b.settled) return "settled";
  if (!b.launched) {
    if (nowSecs < b.commitEndTs) return "joining";
    const total = b.yes + b.no;
    const p = total > 0 ? (b.yes / total) * 10_000 : 0;
    const validOdds = b.yes > 0 && b.no > 0 && p >= 100 && p <= 9900;
    if (b.refunding || total < b.minTotal || !validOdds || nowSecs + 300 >= b.marketEndTs) return "refund";
    return "ready-to-lock";
  }
  if (marketResolved) return "awaiting-settle";
  if (nowSecs < b.marketEndTs) return "live";
  if (nowSecs >= b.marketEndTs + b.voidGraceSecs) return "can-void";
  return "awaiting-result";
}

export interface MarketQuote {
  priceYes: number; // 0..1
  resolved: boolean;
  /** minOutput (raw) for buying `side` with `usdc` mUSDC, 3% slippage, fee-aware. */
  minOut(side: "yes" | "no", usdc: number): number;
}

export async function readMarket(client: PmAmmClient, market: PublicKey): Promise<MarketQuote | null> {
  const m = await client.fetchMarket(market);
  if (!m) return null;
  // Stored reserves are as of lastAccrualTs; every swap accrues first, which shrinks them
  // with L_eff = L0 * sqrt(T - t) at an unchanged price. Quote against the rescaled pool.
  const now = Math.floor(Date.now() / 1000);
  const end = m.endTs.toNumber();
  const l0 = i80f48ToNumber(m.lZero);
  const lLast = l0 * Math.sqrt(Math.max(end - m.lastAccrualTs.toNumber(), 1));
  const lEff = l0 * Math.sqrt(Math.max(end - now, 1));
  const k = lLast > 0 ? Math.min(lEff / lLast, 1) : 1;
  const priceYes = priceFromReserves(i80f48ToNumber(m.reserveYes), i80f48ToNumber(m.reserveNo), lLast);
  const x = i80f48ToNumber(m.reserveYes) * k;
  const y = i80f48ToNumber(m.reserveNo) * k;
  return {
    priceYes: Number.isFinite(priceYes) ? priceYes : 0.5,
    resolved: m.resolved,
    minOut(side, usdc) {
      const { output } = estimateSwapOutput(x, y, lEff, usdc * 1e6 * 0.98, side);
      return Number.isFinite(output) && output > 0 ? Math.floor(output * 0.97) : 1;
    },
  };
}

export function explain(e: unknown): string {
  const mapped = mapAnchorError(e);
  if (mapped) return `${mapped.name}${mapped.msg ? `: ${mapped.msg}` : ""}`;
  const msg = e instanceof Error ? e.message : String(e);
  if (/insufficient (lamports|funds)|0x1\b/i.test(msg)) return "Not enough devnet SOL or mUSDC in this wallet. Use “Top up”.";
  if (/429|Too Many Requests/i.test(msg)) return "Devnet RPC is rate-limiting. Wait a few seconds and try again.";
  return msg.length > 240 ? `${msg.slice(0, 240)}…` : msg;
}

export const fmt = (n: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: n >= 100 ? 0 : 2, minimumFractionDigits: 0 });

export function countdown(secs: number): string {
  if (secs <= 0) return "now";
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
