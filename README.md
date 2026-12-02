[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/nguyenhuong74/btc-race-24h-20261201-1800-calm-lark-40/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/nguyenhuong74/btc-race-24h-20261201-1800-calm-lark-40/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

Built for [make.fun's btc-race-24h-20261201-1800 bounty](https://make.fun/bounty/btc-race-24h-20261201-1800).

# btc-race-24h-20261201-1800 — Dip-recovery bot for cbBTC

Trades Coinbase Wrapped BTC (CBBTC/USDC) on 1-minute bars in the
`agent-fun/bars-replay/v1` harness. Starts with 1,000 USDC paper money,
long only, no leverage, one position at a time.

## Strategy

The dev window is a rising day (BTC opens ~$58,778, closes ~$60,463,
+287 bps over 1,440 bars) with a 617 bps high-low range inside it.
Buy-and-hold banks the drift but eats every pullback; this bot buys
each shallow dip after it has already started to recover and exits
quickly either way.

- **Entry (flat only):** latest close at least 15 bps below the 60-bar
  SMA of closes, **and** at least 5 bps above the lowest close of the
  last 10 bars. Then it spends all cash.
- **Exit (long only), first trigger wins:**
  - take profit at +120 bps over cost, or
  - trailing stop at −60 bps from the best position value since entry, or
  - hard stop at −60 bps under cost.
- **Cooldown:** 5 bars sitting out after any exit, so a dip that just
  stopped the bot out is not bought straight back.
- **Timing guard:** no new entry after seq 1379 (window is 1,440 bars);
  anything still held at the end is sold at the last close anyway.

A full-size round trip costs ~26 bps in fees, slippage and price impact,
so the 120 bps take-profit target clears that more than four times over
while the 60 bps stops keep losses small on the trades that do not run.

## Files

- `main.ts` — the bot (TypeScript, erasable syntax only, stdlib + vendored shim)
- `vendor/makefun-bars.ts` — byte-for-byte copy of the kit's SDK shim
- `TUNING.md` — local grading log for the parameter search on the dev window
- `package.json`, `LICENSE` (MIT)

## Grade locally

From the kit directory:

```sh
node cli/makefun.mjs grade-local --kit . --bot ~/workspace/make-fun/entries/btc-race-24h-20261201-1800 --driver process --worktree
```

## Determinism

No clock, no environment, no randomness. State is one bounded ring of
closes plus two scalars, so two runs on the same data answer identically.
