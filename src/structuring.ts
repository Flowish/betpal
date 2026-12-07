/**
 * Turns one chat line into bet terms, with plain rules (no model call):
 *   "I bet @bob 20 USDC that SOL closes above $250 by Friday"
 *   -> { question: "SOL closes above $250 by Friday?", stake: 20, opponent: "bob", deadline: next Friday 23:59 }
 * Every field is shown to the user and can be edited before anything goes on-chain.
 */

export interface BetTerms {
  question: string; // on-chain name, 1..64 bytes
  stake: number; // creator's stake in mUSDC
  opponent: string | null;
  deadline: Date; // when the outcome is known (market end)
  deadlineLabel: string;
  quickDemo: boolean; // ~8-minute cycle for trying the full flow
  notes: string[]; // what the parser assumed
}

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export const MAX_NAME_BYTES = 64;

function endOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(23, 59, 0, 0);
  return x;
}

/** Finds a deadline phrase. Returns the date and the matched text (kept in the question). */
export function parseDeadline(text: string, now: Date): { date: Date; label: string; match: string } | null {
  const t = text.toLowerCase();
  let m = t.match(/\bin\s+(\d+)\s*(min(?:ute)?s?|hours?|hrs?|h|days?|d|weeks?|w)\b/);
  if (m) {
    const n = Number(m[1]);
    const unit = m[2];
    const ms = unit.startsWith("min")
      ? 60_000
      : unit.startsWith("h")
        ? 3_600_000
        : unit.startsWith("w")
          ? 7 * 86_400_000
          : 86_400_000;
    return { date: new Date(now.getTime() + n * ms), label: m[0], match: m[0] };
  }
  m = t.match(/\b(?:by|before|until|on)\s+(tonight|today|tomorrow)\b/) ?? t.match(/\b(tonight|tomorrow)\b/);
  if (m) {
    const word = m[1];
    const d = new Date(now);
    if (word === "tomorrow") d.setDate(d.getDate() + 1);
    return { date: endOfDay(d), label: word, match: m[0] };
  }
  m = t.match(/\b(?:by|before|until|on|this|next)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  if (m) {
    const target = DAYS.indexOf(m[1]);
    const d = new Date(now);
    let diff = (target - d.getDay() + 7) % 7;
    if (diff === 0) diff = 7;
    if (m[0].startsWith("next") && diff < 7) diff += 7;
    d.setDate(d.getDate() + diff);
    return { date: endOfDay(d), label: m[1], match: m[0] };
  }
  m = t.match(/\b(?:by|before|until|on)\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/);
  if (m) {
    const d = new Date(now.getFullYear(), MONTHS.indexOf(m[1]), Number(m[2]), 23, 59);
    if (d.getTime() < now.getTime()) d.setFullYear(d.getFullYear() + 1);
    return { date: d, label: `${m[1]} ${m[2]}`, match: m[0] };
  }
  m = t.match(/\b(?:by|before|until)\s+(?:the\s+)?end\s+of\s+(?:the\s+)?(week|month)\b/);
  if (m) {
    const d = new Date(now);
    if (m[1] === "week") d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
    else d.setMonth(d.getMonth() + 1, 0);
    return { date: endOfDay(d), label: `end of ${m[1]}`, match: m[0] };
  }
  return null;
}

/** Stake: "20 usdc", "$20", "20 bucks", "a fiver" style numbers. Avoids prices inside the claim ("above $250") by preferring the first amount before "that". */
export function parseStake(text: string): { amount: number; match: string } | null {
  const head = text.split(/\bthat\b/i)[0];
  const patterns = [
    /(\d+(?:\.\d+)?)\s*(?:m?usdc|usd|bucks|dollars)\b/i,
    /\$\s?(\d+(?:\.\d+)?)/,
    /\bbet(?:s)?\s+(?:@?\w+\s+)?(\d+(?:\.\d+)?)\b/i,
  ];
  for (const scope of [head, text]) {
    for (const p of patterns) {
      const m = scope.match(p);
      if (m) return { amount: Number(m[1]), match: m[0] };
    }
    if (scope === text) break;
  }
  return null;
}

export function parseOpponent(text: string): string | null {
  const at = text.match(/@([a-z0-9_]{2,32})/i);
  if (at) return at[1];
  const m = text.match(/\b[Bb]ets?\s+(?!that\b|you\b|I\b|\d)([A-Z][a-z]{1,20})\b/);
  return m ? m[1] : null;
}

function byteLength(s: string) {
  return new TextEncoder().encode(s).length;
}

/** Trims to the 64-byte on-chain name limit without cutting a word or a multi-byte char. */
export function fitName(s: string): string {
  if (byteLength(s) <= MAX_NAME_BYTES) return s;
  let out = "";
  for (const word of s.split(" ")) {
    const next = out ? `${out} ${word}` : word;
    if (byteLength(next + "…?") > MAX_NAME_BYTES) break;
    out = next;
  }
  return (out || s.slice(0, 20)) + "…?";
}

export function structure(text: string, now = new Date()): BetTerms {
  const notes: string[] = [];
  const raw = text.trim().replace(/\s+/g, " ");
  const quickDemo = /\b(demo|quick|test)\b/i.test(raw);

  const stake = parseStake(raw);
  const opponent = parseOpponent(raw);
  const deadline = parseDeadline(raw, now);

  // The claim is what follows "that"; otherwise the whole line minus the "I bet X" part.
  let claim = raw.match(/\bthat\s+(.+)$/i)?.[1] ?? raw.replace(/^.*?\bbets?\b\s*/i, "");
  if (stake && claim.includes(stake.match) && !/\bthat\b/i.test(raw)) claim = claim.replace(stake.match, "");
  claim = claim
    .replace(/@\w+/g, "")
    .replace(/\b(quick\s+)?(demo|test)\b/gi, "")
    .replace(/\s+/g, " ")
    .replace(/[.!?\s]+$/, "")
    .trim();
  if (!claim) claim = "The claim comes true";
  claim = claim.charAt(0).toUpperCase() + claim.slice(1);
  const question = fitName(`${claim}?`);

  let amount = stake?.amount ?? 10;
  if (!stake) notes.push("No stake found: using 10 mUSDC.");
  if (amount < 1) {
    amount = 1;
    notes.push("Minimum stake is 1 mUSDC.");
  }

  let date: Date;
  let label: string;
  if (quickDemo && deadline && deadline.date.getTime() - now.getTime() > 3_600_000) {
    // Demo with a real deadline: short join window, then a market that stays live until then.
    date = deadline.date;
    label = `${deadline.label} (demo: 90 s to join)`;
    notes.push("Demo: 90 s to join, then the market stays live until the deadline.");
  } else if (quickDemo) {
    date = new Date(now.getTime() + 8 * 60_000);
    label = "quick demo (about 8 minutes)";
    notes.push("Quick demo: 90 s to join, outcome after ~8 min.");
  } else if (deadline) {
    date = deadline.date;
    label = deadline.label;
  } else {
    date = new Date(now.getTime() + 24 * 3_600_000);
    label = "in 24 hours";
    notes.push("No deadline found: using 24 hours.");
  }
  // On-chain limits: join window >= 60 s, market >= 300 s after it.
  const minEnd = now.getTime() + (90 + 360) * 1000;
  if (date.getTime() < minEnd) {
    date = new Date(minEnd);
    notes.push("Deadline moved to the shortest allowed (~8 min).");
  }
  return { question, stake: amount, opponent, deadline: date, deadlineLabel: label, quickDemo, notes };
}

/**
 * Splits the time until the deadline into a join window and a market window.
 * Join window: 10% of the time, between 90 s and 24 h (90 s for demos); the market runs until the deadline.
 */
export function windows(deadline: Date, now = new Date(), quick = false) {
  const total = Math.floor((deadline.getTime() - now.getTime()) / 1000);
  const commit = quick ? 90 : Math.max(90, Math.min(24 * 3600, Math.floor(total * 0.1)));
  const market = Math.max(360, total - commit);
  return { commitDurationSecs: commit, marketDurationSecs: market };
}
