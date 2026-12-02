# Tuning log — btc-race-24h-20261201-1800 dev window (1,440 bars)

Strategy: dip-recovery (buy a drop below the SMA that has started to
recover; exit on take-profit, trailing stop, or hard stop; cooldown after
exits). A full round trip costs ~26 bps, so trades must catch moves
larger than that. The dev window is a rising day: open ~$58,778, close
~$60,463 (+287 bps), 617 bps high-low range, 129 flat bars.

A fast local simulator was written to mirror the replay economics
(fill at next bar's open, 4 bps fee, 2 bps slippage, impact 1+a/D vs
the fill bar's open depth, max_slippage 200 bps, final flatten at the
last close). Calibration: the previous race's bot config graded by the
simulator gives PnL −$7.71 on this window, exactly matching
`grade-local` (−$7.71, 2 trades) — the simulator is faithful to the
cent, so the sweep below ran on it (768 + 4,839 configs) and the
finalist was confirmed with `grade-local`.

Coarse sweep (768 configs, dip + trend families): only 4 configs were
both profitable and ≥20 trades. Best of them: dip sma60 dip15 low10
rec5 TP150 trail60 stop60 cool5 → +$10.64, 21 trades, maxDD 0.0284.

Fine sweep around that point (4,839 configs): 37 qualify
(≥20 trades, PnL > 0, maxDD ≤ 0.25). Top of the list:

- sma60 dip15 low10 rec5 TP120 trail60 stop60 cool5: PnL +11.69, 21 trades, maxDD 0.0282
- sma60 dip15 low10 rec5 TP150 trail60 stop60 cool5: PnL +10.64, 21 trades, maxDD 0.0284
- sma60 dip15 low10 rec5 TP180 trail60 stop60 cool5: PnL +9.92, 21 trades, maxDD 0.0349
- sma60 dip10 low10 rec12 TP180 trail60 stop60 cool5: PnL +8.38, 21 trades, maxDD 0.0277
- sma60 dip15 low10 rec5 TP100 trail60 stop60 cool5: PnL +5.73, 21 trades, maxDD 0.0279
- sma60 dip15 low10 rec3 TP120 trail50 stop50 cool10: PnL +4.23, 28 trades, maxDD 0.0211
- sma40 dip10 low10 rec3 TP120 trail50 stop50 cool10: PnL +4.03, 30 trades, maxDD 0.0265

Half-size entries (frac 0.5) never qualified — smaller impact does not
make up for halving the move captured.

## Final config (chosen)

sma 60, dip 15, lowLen 10, recovery 5, TP 120, trail 60, stop 60,
cooldown 5, lastEntry 1379 → +11.69 USDC, 21 trades, maxDD 0.0282.
Plateau check: TP 100–180, dip 10–15, recovery 5–8, SMA 50–80,
cooldown 3–10 all grade positive with 20+ trades. The 120 bps
take-profit is the peak of that plateau, not a spike.
