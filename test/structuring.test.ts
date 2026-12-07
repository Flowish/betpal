import assert from "node:assert/strict";
import { structure, windows, MAX_NAME_BYTES } from "../src/structuring.ts";

const now = new Date(2026, 11, 7, 20, 0, 0); // Mon 7 Dec 2026, 20:00 local

let t = structure("I bet @sam 20 USDC that SOL closes above $250 by Friday", now);
assert.equal(t.stake, 20);
assert.equal(t.opponent, "sam");
assert.equal(t.question, "SOL closes above $250 by Friday?");
assert.equal(t.deadline.getDay(), 5);
assert.equal(t.deadline.getDate(), 11);

t = structure("Bet Mina 15 USDC that Korea beats Japan tomorrow", now);
assert.equal(t.stake, 15);
assert.equal(t.opponent, "Mina");
assert.equal(t.deadline.getDate(), 8);

t = structure("Quick demo: I bet 10 USDC that it rains in 10 minutes", now);
assert.equal(t.quickDemo, true);
assert.equal(t.stake, 10);
assert.equal(Math.round((t.deadline.getTime() - now.getTime()) / 60000), 8);
let w = windows(t.deadline, now);
assert.ok(w.commitDurationSecs >= 60 && w.marketDurationSecs >= 300 + 60);

t = structure("$5 that the build passes in 2 hours", now);
assert.equal(t.stake, 5);
assert.equal(Math.round((t.deadline.getTime() - now.getTime()) / 3600000), 2);

t = structure("I bet that " + "a very long claim ".repeat(10), now);
assert.ok(new TextEncoder().encode(t.question).length <= MAX_NAME_BYTES);
assert.equal(t.stake, 10);

t = structure("bet 30 bucks that Arsenal win the league by May 20", now);
assert.equal(t.stake, 30);
assert.equal(t.deadline.getFullYear(), 2027);
w = windows(t.deadline, now);
assert.equal(w.commitDurationSecs, 24 * 3600);

t = structure("Demo: I bet 20 USDC that SOL closes above $250 by Dec 14", now);
assert.equal(t.quickDemo, true);
assert.equal(t.question, "SOL closes above $250 by Dec 14?");
assert.equal(t.deadline.getDate(), 14);
w = windows(t.deadline, now, t.quickDemo);
assert.equal(w.commitDurationSecs, 90);

console.log("structuring: all checks passed");
