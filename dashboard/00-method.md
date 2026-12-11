# Method — Token Radar v34

## Verdict first: the targets are not met

This build does **not** clear the 0.19 Brier bar. On the binding fold the odds model
scores **0.207556** (AUC 0.738) against a bar of 0.19. The wide fold scores 0.173463
(AUC 0.816). The bar is a number, not a moving line: the honest answer is that this
model misses it, and the quote panel on the detail view says so in the same words.

Everything below is recomputed from the sealed snapshot. No live market data, no calls
out of the process at read time.

## Data

`input/snapshot.json` is a DeFiLlama `/protocols` extract taken 2026-11-14
(sha256 `42a71213…`, 758 protocols, 40-name watchlist, $50M TVL floor). `main.ts`
verifies the hash before it fits anything. The docker/CI run needs no network.

## The board

758 ledger rows = 198 ranked + 416 live-token + 144 set aside.

* Ranked: has a dated listing, a value, and a priceable token; ranked 1..N on 7d drop.
* Live-token: has a symbol but no usable price series — carried, not ranked.
* Set aside: no token, no listing date, or below the floor.
* 40 of 40 watchlist names are on the board; 60+ ranked rows sit outside the watchlist.
* BitFi Basis is rank 2 on the full-population odds.

## Value line

`value = exp(a + b·ln TVL + offset)` fitted on 87 dated-and-priced rows.

* Huber loss, δ = 1.345; scale = 1.4826 × median(|residual|), not centred; 30 IRLS
  iterations; ridge 1e-8; κ = 10 (a category offset is only used once it has 10 rows,
  shrunk φ(n) = n/(n+κ)).
* Fit: a = 8.9244, b = 0.4087, n = 87, residual SD 1.8147.
* Category offsets (Lending −0.2616, RWA +0.1230, Basis Trading +0.4679, …) are
  re-estimated inside each fold, so no held-out row sees its own offset.

## Honest out-of-fold numbers

Definitions, because they differ:

* **two-fold RMSE 1.9276** — split the 87 rows into odd/even, fit on one half, predict
  the other, and take the RMSE of `ln(actual) − ln(predicted)`. Reported in log points.
  It is worse than the in-sample 1.8147, which is the point.
* **walk-forward** — six listing-date blocks, train on all older blocks, predict blocks
  2–5: median miss **2.25×** on value, RMSE **8.61×**, p90 **21.95×**.
* **nearest priced peers** — three rows nearest in TVL, each valued by a line that never
  saw it. The miss column on the detail view is that held-out error, not a residual.

## Odds

Logistic on 54 standardised columns, L2, walk-forward; the two folds are the bw90 recipe
on the full population (758 and 505 rows), not the teman subset.

| fold | n | Brier | AUC |
|---|---|---|---|
| A (wide) | 758 | 0.173463 | 0.815881 |
| B (binding) | 505 | 0.207556 | 0.738040 |

v33 printed **0.1879** from an “OOF audit” of the ranked rows. That audit cannot be
reproduced from this snapshot: every ranked row has `symbol === null`, so the audit has
no positive class to score. The number is recorded here as prior work and is **not**
quoted anywhere on the screens. Fold B 0.2076 is the number to quote.

## Farm arithmetic

One $5,000 ticket, at most 4 positions, $5,000 reserve.

```
exposure = $5,000 × implied ÷ max(TVL, $50M)
gross    = exposure × drop share
carry    = $5,000 × 4.3% × hold ÷ 365
net      = gross − gas − carry
```

Hold is 60/45/30 days by listing age; the drop share and the sliders are the reader's.
Tiers: farm if net > carry, marginal if net > 0, skip otherwise. Strict bar: net >
1.5 × carry. At the printed 10% drop and 30-day hold the full population splits
**22 farm / 38 marginal / 138 skip**, and **12** names clear the strict bar. v33 printed
24 / 41 / 133 with 10 strict because it ranked a different population through a different
drop rule; the shift is a population change, not a fudge.

Gas is the snapshot's own per-chain evidence; BitFi Basis prices on Binance at $3.06.
Chains with no evidence row fall back to $1.24, which is flagged as a fallback, not
measured. BitFi Basis: exposure $579, gross $58, carry $17.67, net $37.27, break-even
3.58% of exposure.

## Reproduce

```
MAKEFUN_OUTPUT_DIR=out node main.ts --input input/snapshot.json
```

Writes `board.json`, `data.js`, the dashboard, `screenshots/`, and `dossier.json`. The
browser recomputes values, odds, tiers and the tier check from `data.js` and prints
✓/≠ for each; the page never hides a mismatch.
