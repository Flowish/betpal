import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { solscanAccountUrl, solscanTxUrl } from "@pm-amm/sdk";
import { useBurnerWallet } from "./useBurnerWallet";
import { structure, windows, fitName, MAX_NAME_BYTES, type BetTerms } from "./structuring";
import {
  type BetView,
  type MarketQuote,
  type Phase,
  countdown,
  explain,
  fmt,
  micro,
  phaseOf,
  readMarket,
  short,
  toView,
} from "./chain";

type Wallet = ReturnType<typeof useBurnerWallet>;

const EXAMPLES = [
  "I bet @sam 20 USDC that SOL closes above $250 by Friday",
  "Bet Mina 15 USDC that Korea beats Japan tomorrow",
  "Quick demo: I bet 10 USDC that it rains in 10 minutes",
];

function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const m = hash.match(/^#\/bet\/([1-9A-HJ-NP-Za-km-z]{32,44})/);
  return m ? { page: "bet" as const, id: m[1] } : { page: "home" as const };
}

function useNow() {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export default function App() {
  const wallet = useBurnerWallet();
  const route = useHashRoute();
  return (
    <div className="shell">
      <header className="top">
        <a className="brand" href="#/">
          <span className="logo">B</span> BetPal <span className="badge">devnet</span>
        </a>
        <WalletChip wallet={wallet} />
      </header>
      {route.page === "home" ? <Home wallet={wallet} /> : <BetPage key={route.id} id={route.id} wallet={wallet} />}
      <footer className="foot">
        Play money on Solana devnet. Escrow, odds and payouts run on the{" "}
        <a href="https://github.com/sparkfun-labs/pm-amm" target="_blank" rel="noreferrer">
          pm-AMM
        </a>{" "}
        bet vault program. The wallet key stays in this browser.
      </footer>
    </div>
  );
}

function WalletChip({ wallet }: { wallet: Wallet }) {
  const { publicKey, balances, status, error, topUp } = wallet;
  if (status === "loading" || !publicKey) return <div className="chip">Creating wallet…</div>;
  return (
    <div className="chip" title={error ?? "Burner wallet created in this browser"}>
      {status === "funding" ? (
        <span>Funding wallet…</span>
      ) : (
        <>
          <a href={solscanAccountUrl(publicKey.toBase58())} target="_blank" rel="noreferrer">
            {short(publicKey.toBase58())}
          </a>
          <b>{fmt(balances?.usdc ?? 0)} mUSDC</b>
          <span className="muted">{(balances?.sol ?? 0).toFixed(3)} SOL</span>
          {(status === "error" || (balances && (balances.usdc < 10 || balances.sol < 0.01))) && (
            <button className="link" onClick={topUp}>
              Top up
            </button>
          )}
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ home */

function Home({ wallet }: { wallet: Wallet }) {
  const [text, setText] = useState(EXAMPLES[0]);
  const parsed = useMemo(() => structure(text), [text]);
  const [terms, setTerms] = useState<BetTerms>(parsed);
  useEffect(() => setTerms(parsed), [parsed]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const nameBytes = new TextEncoder().encode(terms.question).length;
  const canCreate =
    wallet.status === "ready" && !busy && terms.stake >= 1 && nameBytes >= 1 && nameBytes <= MAX_NAME_BYTES;

  async function create() {
    if (!wallet.client) return;
    setErr(null);
    try {
      const w = windows(terms.deadline, new Date(), terms.quickDemo);
      setBusy("Creating the escrow vault…");
      const { betVaultPda } = await wallet.client.send.createBetVault({
        name: terms.question,
        commitDurationSecs: w.commitDurationSecs,
        marketDurationSecs: w.marketDurationSecs,
        minTotal: 2,
        lpBps: 5000,
        voidGraceSecs: w.marketDurationSecs < 3600 ? 300 : 7 * 86400,
      });
      setBusy("Locking your stake on YES…");
      await wallet.client.send.betCommit(new PublicKey(betVaultPda), "yes", terms.stake);
      rememberBet(betVaultPda);
      wallet.refresh();
      window.location.hash = `#/bet/${betVaultPda}`;
    } catch (e) {
      setErr(explain(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <main>
      <section className="hero">
        <h1>Type the bet. The chain holds the money.</h1>
        <p className="lead">
          One line from your group chat becomes an escrow on Solana: both sides lock their stake, the stakes set the
          odds, and the winner is paid by the program, not by a promise.
        </p>
      </section>

      <section className="card">
        <label className="lbl" htmlFor="line">
          Your bet, as you would text it
        </label>
        <textarea id="line" rows={2} value={text} onChange={(e) => setText(e.target.value)} maxLength={200} />
        <div className="chips">
          {EXAMPLES.map((ex) => (
            <button key={ex} className="ghost" onClick={() => setText(ex)}>
              {ex}
            </button>
          ))}
        </div>

        <div className="terms">
          <div className="term wide">
            <span className="k">Question (YES / NO)</span>
            <input
              value={terms.question}
              onChange={(e) => setTerms({ ...terms, question: e.target.value })}
              onBlur={() => setTerms((t) => ({ ...t, question: fitName(t.question) }))}
            />
            <span className={nameBytes > MAX_NAME_BYTES ? "hint bad" : "hint"}>
              {nameBytes}/{MAX_NAME_BYTES} bytes stored on-chain
            </span>
          </div>
          <div className="term">
            <span className="k">Your stake on YES</span>
            <div className="row">
              <input
                type="number"
                min={1}
                step={1}
                value={terms.stake}
                onChange={(e) => setTerms({ ...terms, stake: Number(e.target.value) })}
              />
              <span className="unit">mUSDC</span>
            </div>
          </div>
          <div className="term">
            <span className="k">Outcome known</span>
            <div className="v">{terms.deadline.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</div>
            <span className="hint">{terms.deadlineLabel}</span>
          </div>
          <div className="term">
            <span className="k">Against</span>
            <div className="v">{terms.opponent ? `@${terms.opponent}` : "anyone with the link"}</div>
            <span className="hint">they take NO</span>
          </div>
        </div>
        {terms.notes.length > 0 && <p className="note">{terms.notes.join(" ")}</p>}

        <button className="primary" disabled={!canCreate} onClick={create}>
          {busy ?? (wallet.status === "ready" ? `Create bet and lock ${fmt(terms.stake)} mUSDC` : wallet.status === "error" ? "Wallet not funded yet" : "Preparing wallet…")}
        </button>
        {err && <p className="error">{err}</p>}
        {wallet.status === "error" && (
          <p className="error">
            Wallet funding failed: {wallet.error}.{" "}
            <button className="link" onClick={wallet.topUp}>
              Try again
            </button>
          </p>
        )}
      </section>

      <section className="how">
        <div>
          <b>1. Lock</b>
          <span>Both sides put their stake into a program-owned vault. No one holds the pot.</span>
        </div>
        <div>
          <b>2. Odds from stakes</b>
          <span>70 on YES against 30 on NO opens at 70%. Half the pot becomes a market others can trade.</span>
        </div>
        <div>
          <b>3. Settle</b>
          <span>The named resolver calls the result. Winners claim the pot, pro-rata. No result: everyone is refunded.</span>
        </div>
      </section>

      <Feed wallet={wallet} />
    </main>
  );
}

const MINE_KEY = "betpal-mine";
function rememberBet(pda: string) {
  try {
    const cur: string[] = JSON.parse(localStorage.getItem(MINE_KEY) ?? "[]");
    if (!cur.includes(pda)) localStorage.setItem(MINE_KEY, JSON.stringify([pda, ...cur].slice(0, 30)));
  } catch {
    /* ignore */
  }
}
function myBets(): string[] {
  try {
    return JSON.parse(localStorage.getItem(MINE_KEY) ?? "[]");
  } catch {
    return [];
  }
}

function Feed({ wallet }: { wallet: Wallet }) {
  const [bets, setBets] = useState<BetView[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const now = useNow();
  const client = wallet.client;
  useEffect(() => {
    if (!client) return;
    let off = false;
    client
      .fetchAllBetVaults()
      .then((all) => {
        if (off) return;
        const views = all
          .map((a) => toView(a.publicKey, a.account))
          .sort((a, b) => b.commitEndTs - a.commitEndTs)
          .slice(0, 12);
        setBets(views);
      })
      .catch((e) => !off && setErr(explain(e)));
    return () => {
      off = true;
    };
  }, [client]);

  const mine = myBets();
  return (
    <section>
      <h2>Recent bets on devnet</h2>
      {err && <p className="error">{err}</p>}
      {!bets && !err && <p className="muted">Loading from chain…</p>}
      {bets && bets.length === 0 && <p className="muted">No bets yet. Create the first one above.</p>}
      <div className="feed">
        {bets?.map((b) => {
          const total = b.yes + b.no;
          const p = total > 0 ? Math.round((b.yes / total) * 100) : 50;
          const ph = phaseOf(b, false, now);
          return (
            <a key={b.pda} className="feeditem" href={`#/bet/${b.pda}`}>
              <div className="q">
                {b.name} {mine.includes(b.pda) && <span className="badge you">yours</span>}
              </div>
              <div className="bar small">
                <span style={{ width: `${p}%` }} />
              </div>
              <div className="meta">
                <span>{fmt(total)} mUSDC in the pot</span>
                <span>{PHASE_LABEL[ph]}</span>
              </div>
            </a>
          );
        })}
      </div>
    </section>
  );
}

const PHASE_LABEL: Record<Phase, string> = {
  joining: "Open to join",
  "ready-to-lock": "Waiting to lock",
  refund: "Refunding",
  live: "Locked, market live",
  "awaiting-result": "Waiting for the result",
  "awaiting-settle": "Result in, settling",
  settled: "Settled",
  voided: "Voided, refunded",
  "can-void": "No result, can be voided",
};

/* --------------------------------------------------------------- bet page */

interface TxLog {
  label: string;
  sig: string;
}

function BetPage({ id, wallet }: { id: string; wallet: Wallet }) {
  const { client, publicKey } = wallet;
  const pda = useMemo(() => new PublicKey(id), [id]);
  const now = useNow();
  const [bet, setBet] = useState<BetView | null>(null);
  const [quote, setQuote] = useState<MarketQuote | null>(null);
  const [mine, setMine] = useState<{ yes: number; no: number } | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [log, setLog] = useState<TxLog[]>([]);
  const [stake, setStake] = useState(10);
  const [copied, setCopied] = useState(false);
  const loading = useRef(false);

  const load = useCallback(async () => {
    if (!client || loading.current) return;
    loading.current = true;
    try {
      const v = await client.fetchBetVault(pda);
      if (!v) {
        setMissing(true);
        return;
      }
      const view = toView(pda, v);
      setBet(view);
      if (view.market) setQuote(await readMarket(client, view.market));
      if (publicKey) {
        const pos = await client.fetchBetPosition(pda, publicKey);
        setMine(pos ? { yes: micro(pos.yesAmount), no: micro(pos.noAmount) } : { yes: 0, no: 0 });
      }
    } catch (e) {
      console.warn("refresh failed", e);
    } finally {
      loading.current = false;
    }
  }, [client, pda, publicKey]);

  useEffect(() => {
    load();
    const t = setInterval(load, 7000);
    return () => clearInterval(t);
  }, [load]);

  async function run(label: string, fn: () => Promise<string | { signature: string }>) {
    setErr(null);
    setBusy(label);
    try {
      const r = await fn();
      const sig = typeof r === "string" ? r : r.signature;
      setLog((l) => [{ label, sig }, ...l]);
      await load();
      wallet.refresh();
    } catch (e) {
      setErr(explain(e));
    } finally {
      setBusy(null);
    }
  }

  if (missing)
    return (
      <main>
        <p className="center">
          This bet was not found on devnet. <a href="#/">Back to BetPal</a>
        </p>
      </main>
    );
  if (!bet || !client) return <p className="center muted">Loading the bet from chain…</p>;

  const me = publicKey?.toBase58();
  const phase = phaseOf(bet, quote?.resolved ?? false, now);
  const total = bet.yes + bet.no;
  const pYes = total > 0 ? bet.yes / total : 0.5;
  const isResolver = me === bet.resolver;
  const canLaunch = me === bet.authority || isResolver;
  const myTotal = (mine?.yes ?? 0) + (mine?.no ?? 0);
  const ready = wallet.status === "ready" && !busy;
  const won = bet.winningSide === 1 ? "YES" : bet.winningSide === 2 ? "NO" : null;
  const myWinStake = bet.winningSide === 1 ? (mine?.yes ?? 0) : bet.winningSide === 2 ? (mine?.no ?? 0) : 0;

  const est = (side: "yes" | "no", amount: number) => {
    const sideTotal = (side === "yes" ? bet.yes : bet.no) + amount;
    return ((total + amount) * amount) / sideTotal;
  };

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt("Copy this link", window.location.href);
    }
  };

  return (
    <main>
      <a className="back" href="#/">
        ← New bet
      </a>
      <section className="card">
        <div className="status">
          <span className={`pill ${phase}`}>{PHASE_LABEL[phase]}</span>
          <button className="ghost" onClick={share}>
            {copied ? "Link copied" : "Copy invite link"}
          </button>
        </div>
        <h1 className="q1">{bet.name}</h1>

        <div className="sides">
          <div>
            <span className="yes">YES</span> <b>{fmt(bet.yes)}</b> mUSDC
          </div>
          <div className="pct">{total > 0 ? `${Math.round(pYes * 100)}% / ${100 - Math.round(pYes * 100)}%` : "no stakes yet"}</div>
          <div className="r">
            <b>{fmt(bet.no)}</b> mUSDC <span className="no">NO</span>
          </div>
        </div>
        <div className="bar">
          <span style={{ width: `${total > 0 ? pYes * 100 : 50}%` }} />
        </div>
        <div className="meta">
          <span>
            Pot {fmt(total)} mUSDC · {bet.commitCount} {bet.commitCount === 1 ? "stake" : "stakes"}
          </span>
          {myTotal > 0 && (
            <span>
              You: {mine!.yes > 0 && `${fmt(mine!.yes)} on YES`} {mine!.no > 0 && `${fmt(mine!.no)} on NO`}
            </span>
          )}
        </div>

        <Timeline bet={bet} phase={phase} now={now} />

        {/* ---- actions by phase ---- */}
        {phase === "joining" && (
          <div className="act">
            <p>
              Joining closes in <b>{countdown(bet.commitEndTs - now)}</b>. Pick a side and lock your stake.
            </p>
            <div className="row">
              <input type="number" min={1} step={1} value={stake} onChange={(e) => setStake(Number(e.target.value))} />
              <span className="unit">mUSDC</span>
            </div>
            <div className="two">
              <button
                className="primary yesbtn"
                disabled={!ready || stake < 1}
                onClick={() => run(`Staked ${stake} on YES`, () => client.send.betCommit(pda, "yes", stake))}
              >
                Take YES <small>win ≈ {fmt(est("yes", stake))}</small>
              </button>
              <button
                className="primary nobtn"
                disabled={!ready || stake < 1}
                onClick={() => run(`Staked ${stake} on NO`, () => client.send.betCommit(pda, "no", stake))}
              >
                Take NO <small>win ≈ {fmt(est("no", stake))}</small>
              </button>
            </div>
            <p className="hint">Estimate if your side wins and stakes stay as they are now.</p>
          </div>
        )}

        {phase === "ready-to-lock" && (
          <div className="act">
            <p>
              Both sides are in. Locking sets the odds at {Math.round(pYes * 100)}% YES and opens the market until{" "}
              {new Date(bet.marketEndTs * 1000).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}.
            </p>
            {canLaunch ? (
              <button className="primary" disabled={!ready} onClick={() => run("Bet locked, market opened", () => client.send.launchBetVault(pda))}>
                Lock the bet
              </button>
            ) : (
              <p className="muted">Waiting for the creator ({short(bet.authority)}) to lock it.</p>
            )}
            <p className="hint">Must be locked at least 5 minutes before the outcome time, or stakes are refunded.</p>
          </div>
        )}

        {phase === "refund" && (
          <div className="act">
            <p>This bet cannot start (one side is empty, or it was not locked in time). Stakes go back 1:1.</p>
            <button className="primary" disabled={!ready || myTotal <= 0} onClick={() => run("Stake refunded", () => client.send.refundBet(pda))}>
              {myTotal > 0 ? `Refund my ${fmt(myTotal)} mUSDC` : "Nothing to refund for this wallet"}
            </button>
          </div>
        )}

        {phase === "live" && bet.market && (
          <div className="act">
            <p>
              Locked. Result in <b>{countdown(bet.marketEndTs - now)}</b>. Market price of YES now:{" "}
              <b>{quote ? `${(quote.priceYes * 100).toFixed(1)}%` : "…"}</b>
            </p>
            <p className="hint">
              Not in the bet? You can still back a side: {Math.round(bet.effectiveLpBps / 100)}% of the pot is liquidity
              on a pm-AMM market (2% fee, half of it flows back into the pot). If the bet is voided, a one-sided position bought here pays nothing.
            </p>
            <div className="two">
              <button
                className="ghost big"
                disabled={!ready || !quote}
                onClick={() => run("Bought YES for 5 mUSDC", () => client.send.swap(bet.market!, "usdcToYes", 5_000_000, quote!.minOut("yes", 5)))}
              >
                Buy YES · 5 mUSDC
              </button>
              <button
                className="ghost big"
                disabled={!ready || !quote}
                onClick={() => run("Bought NO for 5 mUSDC", () => client.send.swap(bet.market!, "usdcToNo", 5_000_000, quote!.minOut("no", 5)))}
              >
                Buy NO · 5 mUSDC
              </button>
            </div>
          </div>
        )}

        {phase === "awaiting-result" && (
          <div className="act">
            <p>Time is up. The resolver ({short(bet.resolver)}) calls the result.</p>
            {isResolver ? (
              <div className="two">
                <button className="primary yesbtn" disabled={!ready} onClick={() => run("Result: YES", () => client.send.resolveBetVault(pda, "yes"))}>
                  YES happened
                </button>
                <button className="primary nobtn" disabled={!ready} onClick={() => run("Result: NO", () => client.send.resolveBetVault(pda, "no"))}>
                  NO, it did not
                </button>
              </div>
            ) : (
              <p className="muted">
                If no result is posted within {countdown(bet.voidGraceSecs)}, anyone can void the bet and every stake is
                refunded.
              </p>
            )}
          </div>
        )}

        {phase === "awaiting-settle" && (
          <div className="act">
            <p>The result is on-chain. Anyone can settle the pot.</p>
            <button className="primary" disabled={!ready} onClick={() => run("Pot settled", () => client.send.settleBetVault(pda))}>
              Settle the pot
            </button>
          </div>
        )}

        {phase === "can-void" && (
          <div className="act">
            <p>No result was posted in time. Voiding refunds every stake pro-rata. Outside traders holding only one side get nothing.</p>
            <button className="primary" disabled={!ready} onClick={() => run("Bet voided", () => client.send.voidBetVault(pda))}>
              Void and refund everyone
            </button>
          </div>
        )}

        {(phase === "settled" || phase === "voided") && (
          <div className="act">
            {phase === "settled" ? (
              <p>
                <b>{won} won.</b> Payout pool: {fmt(bet.payoutPool)} mUSDC, split among {won} stakes.
              </p>
            ) : (
              <p>Voided: every stake is refunded pro-rata.</p>
            )}
            {mine && myTotal > 0 ? (
              phase === "voided" || myWinStake > 0 ? (
                <button className="primary" disabled={!ready} onClick={() => run("Payout claimed", () => client.send.claimBet(pda))}>
                  Claim my payout
                </button>
              ) : (
                <p className="muted">Your side lost this one. Nothing to claim.</p>
              )
            ) : (
              <p className="muted">Nothing left to claim for this wallet.</p>
            )}
          </div>
        )}

        {busy && <p className="busy">{busy}… sending to devnet</p>}
        {err && <p className="error">{err}</p>}

        {log.length > 0 && (
          <ul className="log">
            {log.map((l) => (
              <li key={l.sig}>
                ✓ {l.label} ·{" "}
                <a href={solscanTxUrl(l.sig)} target="_blank" rel="noreferrer">
                  view transaction
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="facts">
        <div>
          <span className="k">Escrow vault</span>
          <a href={solscanAccountUrl(bet.pda)} target="_blank" rel="noreferrer">
            {short(bet.pda)}
          </a>
        </div>
        <div>
          <span className="k">Resolver</span>
          <a href={solscanAccountUrl(bet.resolver)} target="_blank" rel="noreferrer">
            {short(bet.resolver)}
          </a>
          {isResolver && <span className="badge you">you</span>}
        </div>
        {bet.market && (
          <div>
            <span className="k">Market</span>
            <a href={solscanAccountUrl(bet.market.toBase58())} target="_blank" rel="noreferrer">
              {short(bet.market.toBase58())}
            </a>
          </div>
        )}
      </section>
    </main>
  );
}

function Timeline({ bet, phase, now }: { bet: BetView; phase: Phase; now: number }) {
  const order: Phase[] = ["joining", "ready-to-lock", "live", "awaiting-result", "awaiting-settle", "settled"];
  const idx = phase === "refund" || phase === "voided" || phase === "can-void" ? -1 : order.indexOf(phase);
  const steps = [
    { t: "Join", d: now < bet.commitEndTs ? `closes in ${countdown(bet.commitEndTs - now)}` : "closed", at: 0 },
    { t: "Lock", d: bet.launched ? "odds set" : "creator locks", at: 1 },
    { t: "Outcome", d: now < bet.marketEndTs ? `in ${countdown(bet.marketEndTs - now)}` : "time is up", at: 2 },
    { t: "Result", d: "resolver calls it", at: 3 },
    { t: "Payout", d: "winners claim", at: 5 },
  ];
  return (
    <ol className="timeline">
      {steps.map((s) => (
        <li key={s.t} className={idx > s.at || (idx === 5 && s.at === 5) ? "done" : idx === s.at || (idx === 4 && s.at === 3) ? "on" : ""}>
          <b>{s.t}</b>
          <span>{s.d}</span>
        </li>
      ))}
    </ol>
  );
}
