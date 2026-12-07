# BetPal

**Type the bet. The chain holds the money.**

Friends bet in group chats all the time, and the loser often never pays. BetPal turns one chat line into an escrow on Solana: both sides lock their stake in a program-owned vault, the stakes set the odds, and the winner is paid by the program.

Built for the Solana Foundation **Perps and Prediction Markets** hackathon (consumer track: markets inside the conversations people already have).

- Live demo (devnet): https://flowish.github.io/betpal/
- Network: Solana **devnet**, play money (mUSDC)

## How it works

1. **Type it.** `I bet @sam 20 USDC that SOL closes above $250 by Friday`
2. **Check the terms.** BetPal pulls out the question, the stake and the deadline with plain parsing rules (`src/structuring.ts`, no model call). Every field is shown and editable before anything is sent.
3. **Lock.** One tap creates a pm-AMM **bet vault** and locks your stake on YES. Share the link; your friend takes the other side.
4. **Odds from stakes.** 20 on YES against 10 on NO opens at 67%. Half of the pot becomes liquidity on a pm-AMM market, so people outside the bet can back a side too. The 2% swap fee's creator half flows back into the pot.
5. **Settle.** After the deadline the resolver posts the result, anyone can settle, and winners claim the pot pro-rata. If no result is posted, anyone can void the bet and every stake is refunded.

No wallet install: each visitor gets a burner wallet created in the browser and funded by the pm-AMM devnet faucet.

## Why Solana

- A bet between friends is small. It only makes sense if creating, joining and settling cost a fraction of a cent and confirm in seconds.
- The escrow is a program-derived account: no person or server holds the pot, and the vault itself is the only authority that can resolve its market.
- The bet is also a tradable market from the moment it is locked, using the pm-AMM curve (liquidity that decays towards expiry), instead of a closed two-person contract.

## What is on-chain and what is not

| Step | Where |
|---|---|
| Stake custody, odds, payout, refund, void | pm-AMM program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` (bet vault v2) |
| Outside trading on the bet | pm-AMM market created at lock |
| Turning the chat line into terms | browser, rule-based |
| Result | the resolver (the bet creator by default) posts it; there is no oracle yet |

## Built during the hackathon

Everything in `src/` and `test/` was written during the hackathon window. BetPal does not include a Solana program of its own.

Open source used:

- [pm-AMM](https://github.com/sparkfun-labs/pm-amm) (MIT): the on-chain program and its TypeScript SDK. The bet vault API is not in the npm release (0.2.0) yet, so `scripts/vendor-sdk.sh` builds `packages/sdk` at commit `d5b407b` into `vendor/pm-amm-sdk`.
- `src/burner.ts` and `src/useBurnerWallet.ts` are adapted from the pm-AMM burner wallet kit (MIT).
- React, Vite, `@solana/web3.js`, `@anchor-lang/core`, `@solana/spl-token`.

## Run it

```bash
bash scripts/vendor-sdk.sh   # once: builds the pm-AMM SDK
npm install
npm test        # parser checks
npm run dev     # http://localhost:5173
npm run build   # static site in dist/
```

Try the full cycle in about 8 minutes: start the line with `Quick demo:`. That gives a 90-second join window and a result time about 8 minutes out. Open the invite link in a second browser profile to play the other side.

## Verified on devnet

On 8 Dec 2026 a full cycle ran from the live demo: create, join, lock, an outside trade, result, settle and claim. The settled bet is here: https://flowish.github.io/betpal/#/bet/DfWGkeDMHFEUScosF3D9zhHjcdk7qCd7t5vjng9Z8HP6

A live market from the demo stays open until 14 Dec 2026, so you can trade on it with a fresh wallet: https://flowish.github.io/betpal/#/bet/8N6DJWfrzxknCegwhLLTWzFM6gymqsXQG5JeVRghHPUp

The pm-AMM faucet currently gives each burner wallet 0.02 SOL, which covers joining and trading. Creating and locking a bet took about 0.03 SOL in that run. If the wallet runs short, paste its address into https://faucet.solana.com.

## Limits

- Devnet only. The burner key lives in `localStorage`; never use this pattern with real funds.
- The resolver is trusted to post the true result. The void path protects against a resolver who disappears, not one who lies. An oracle or dispute window is the next step.
- The creator must lock the bet after the join window and at least 5 minutes before the deadline; otherwise stakes are refunded 1:1.

## License

MIT
