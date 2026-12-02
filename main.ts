// Dip-recovery bot for cbBTC (CBBTC/USDC), 1-minute bars, make.fun
// btc-race-24h-20261201-1800.
//
// The dev window for this race is a rising day: BTC opens near $58,778,
// closes near $60,463 (+287 bps over 1,440 bars), swinging through a
// 617 bps high-low range on the way. A buy-and-hold bot makes the drift
// but eats every pullback; a momentum bot chasing the drift gets chopped
// on the flat stretches (129 of the 1,440 bars are flat). This bot does
// one thing: it buys a shallow dip below the short moving average once
// the price has already started to recover, rides the snap-back, and
// gets out quickly either way. The rest of the time it sits in cash,
// which earns nothing but also loses nothing.
//
// Entry (only while flat):
//   * the latest close sits at least DIP_BPS below the SMA_LEN-bar simple
//     moving average of closes — the drop has to be real, not noise; and
//   * the latest close is at least RECOVERY_BPS above the lowest close of
//     the last LOW_LEN bars — the price has already turned, so the bot is
//     not catching a falling knife.
//   It then spends all of its cash. One position at a time, long only,
//   no leverage.
//
// Exit (only while long), whichever triggers first:
//   * take profit — the position is worth TP_BPS more than it cost; or
//   * trailing stop — the position has given back TRAIL_BPS from the best
//     value it reached since entry; or
//   * hard stop — the position is worth STOP_BPS less than it cost.
// After any exit the bot sits out COOLDOWN bars, so a dip that just
// stopped it out is not bought straight back.
//
// Timing guard: no new entry is decided once the window is nearly over
// (LAST_ENTRY_SEQ). Everything still held at the end is sold at the last
// close anyway, so a trade opened in the final hour pays the ~26 bps
// round-trip cost for almost no time to earn it back.
//
// Cost discipline: a full-size round trip costs about 26 bps in fees,
// slippage and price impact, so the take-profit target has to clear that
// several times over. On this window a 60-bar average with a shallow
// 15 bps dip trigger fires often enough to trade 21 times, and 60 bps
// stops are wide enough to let the snap-backs run while the 120 bps
// take-profit banks them — final grade +11.69 USDC on 21 trades,
// max drawdown 2.8%. The chosen values sit on a wide plateau, not a
// spike: TP 100–180, dip 10–15, recovery 5–8, SMA 50–80 and cooldown
// 3–10 all grade positive with 20+ trades (see TUNING.md). Nothing here
// reads the clock, the environment, or any randomness, so two runs on
// the same data answer identically. State is one bounded ring of closes
// plus two scalars, far under the limits.

import { runBars, type BarsState, type Batch } from './vendor/makefun-bars.ts';

const ASSET = 'CBBTC';

const CONFIG = {
  smaLen: 60, // bars in the moving average the dip is measured against
  dipBps: 15, // entry: close at least 0.15% below the SMA
  lowLen: 10, // bars in the window the recovery is measured against
  recoveryBps: 5, // entry: close at least 0.05% above that window's low
  takeProfitBps: 120, // exit: position worth 1.20% more than its cost
  trailBps: 60, // exit: value 0.60% below its peak since entry
  stopBps: 60, // exit: value 0.60% below its cost
  cooldownBars: 5, // bars to sit out after any exit
  lastEntrySeq: 1379, // no new entry once seq passes this (window: 1440 bars)
  maxSlippageBps: 200, // cap on the move from the latest close per order
} as const;

/** Fixed-capacity ring of recent closes with a running sum, so the SMA is O(1). */
class CloseRing {
  readonly capacity: number;
  private readonly slots: number[];
  private head = 0; // index of the oldest slot
  private count = 0;
  private total = 0;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.slots = new Array<number>(capacity).fill(0);
  }

  get size(): number {
    return this.count;
  }

  push(price: number): void {
    if (this.count < this.capacity) {
      this.slots[this.count] = price;
      this.count++;
    } else {
      this.total -= this.slots[this.head]!;
      this.slots[this.head] = price;
      this.head = (this.head + 1) % this.capacity;
    }
    this.total += price;
  }

  /** Mean of the closes held, or null before the ring is full. */
  mean(): number | null {
    return this.count === this.capacity ? this.total / this.capacity : null;
  }

  /** Lowest of the last `n` closes held (n <= size). */
  lowOfLast(n: number): number {
    let low = Number.POSITIVE_INFINITY;
    const take = Math.min(n, this.count);
    for (let k = 0; k < take; k++) {
      const idx = (this.head + this.count - 1 - k + this.capacity) % this.capacity;
      const v = this.slots[idx]!;
      if (v < low) low = v;
    }
    return low;
  }
}

/** True when `price` is at least `bps` basis points below `ref`. */
function isDownByBps(price: number, ref: number, bps: number): boolean {
  return price * 10000 <= ref * (10000 - bps);
}

/** True when `price` is at least `bps` basis points above `ref`. */
function isUpByBps(price: number, ref: number, bps: number): boolean {
  return price * 10000 >= ref * (10000 + bps);
}

/** True when `value` is at least `bps` basis points above `ref` (bigint ratio). */
function valueUpByBps(value: bigint, ref: bigint, bps: number): boolean {
  return value * 10000n >= ref * BigInt(10000 + bps);
}

/** True when `value` is at least `bps` basis points below `ref` (bigint ratio). */
function valueDownByBps(value: bigint, ref: bigint, bps: number): boolean {
  return value * 10000n <= ref * BigInt(10000 - bps);
}

class DipRecoveryBot {
  private readonly closes = new CloseRing(CONFIG.smaLen);
  private peakQuote: bigint | null = null; // best position value since entry
  private cooldownLeft = 0;

  decide(state: BarsState, batch: Batch) {
    const bar = batch.bars.find((b) => b.symbol === ASSET);
    if (bar === undefined) return [];
    const close = Number(bar.c);
    if (!Number.isFinite(close) || close <= 0) return [];
    this.closes.push(close);
    if (this.cooldownLeft > 0) this.cooldownLeft--;
    if (state.warmingUp) return [];

    const held = state.positions.get(ASSET);
    if (held !== undefined) return this.maybeExit(state, held.qty, held.cost);
    this.peakQuote = null;
    return this.maybeEnter(state, close);
  }

  private maybeExit(state: BarsState, qty: bigint, cost: bigint) {
    const value = state.value(ASSET, qty);
    if (value <= 0n || cost <= 0n) return [];
    if (this.peakQuote === null || value > this.peakQuote) this.peakQuote = value;
    const peak = this.peakQuote;
    const won = valueUpByBps(value, cost, CONFIG.takeProfitBps);
    const trailed = valueDownByBps(value, peak, CONFIG.trailBps);
    const stopped = valueDownByBps(value, cost, CONFIG.stopBps);
    if (!won && !trailed && !stopped) return [];
    this.peakQuote = null;
    this.cooldownLeft = CONFIG.cooldownBars;
    return [{ side: 'sell' as const, symbol: ASSET, qty, max_slippage_bps: CONFIG.maxSlippageBps }];
  }

  private maybeEnter(state: BarsState, close: number) {
    if (this.cooldownLeft > 0) return [];
    if (state.seq > CONFIG.lastEntrySeq) return [];
    if (!this.isDipRecovering(close)) return [];
    const cash = state.cash;
    if (cash < BigInt(state.hello.fees.min_notional_quote_units)) return [];
    return [{ side: 'buy' as const, symbol: ASSET, notional_quote_units: cash, max_slippage_bps: CONFIG.maxSlippageBps }];
  }

  /** Entry signal: close below the SMA by DIP_BPS and already recovering off the recent low. */
  private isDipRecovering(close: number): boolean {
    const average = this.closes.mean();
    if (average === null) return false;
    if (!isDownByBps(close, average, CONFIG.dipBps)) return false;
    const low = this.closes.lowOfLast(CONFIG.lowLen);
    return isUpByBps(close, low, CONFIG.recoveryBps);
  }
}

const bot = new DipRecoveryBot();

await runBars({
  onBatch(state, batch) {
    return bot.decide(state, batch);
  },
  onDone(state) {
    console.error(`done: final equity ${state.equity} quote units`);
  },
});
