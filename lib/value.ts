// Token Radar v34 — the value fit: ln market cap as a line in ln TVL plus a shrunk category offset.
//
// Fit set: priced, dated, non-CEX protocols (TVL > 0, market cap > 0). Huber-weighted least squares
// at delta = 1.345 with 30 IRLS iterations, ridge 1e-8. The offset for a category is its mean
// residual shrunk by n/(n+20), categories with fewer than 4 dated protocols get none.
// The shipped a and b are the rounded coefficients; the browser recomputes value from them.

import { dot, lcg, medianAbs, medianEven, ols, quantile, rmse } from './stat.ts';
import { AGE_UNKNOWN, ageDays, asOfMs, type Proto, type Snap } from './spec.ts';
import { walkBlocks } from './odds.ts';

export const VALUE_KAPPA = 10;
export const VALUE_MIN_N = 4;
export const VALUE_DELTA = 1.345;
export const VALUE_RIDGE = 1e-8;
export const VALUE_ITERS = 30;

export interface OffsetRow {
  category: string;
  n: number;
  mean_residual: number;
  shrink: number;
  offset: number;
  multiple: number;
}

export interface ValueFit {
  a: number;
  b: number;
  n: number;
  offsets: OffsetRow[];
  excluded: OffsetRow[];
  residual_sd: number;
  rmse: number;
  male: number;
  two_fold_rmse: number;
  walk_miss: number;
  walk_rmse: number;
  walk_p90: number;
  priced: number;
  undated: number;
}

const round = (x: number, d = 4): number => Number(x.toFixed(d));

/**
 * Huber IRLS with the scale set at 1.4826 x the median absolute residual (not centred): the
 * recorded fit behind the shipped constants. Delta is 1.345, the 95%-efficiency tuning.
 */
function robustFit(X: number[][], y: number[], iters = VALUE_ITERS): number[] {
  let beta = ols(X, y, VALUE_RIDGE);
  for (let it = 0; it < iters; it++) {
    const res = X.map((x, i) => y[i] - dot(beta, x));
    const cut = Math.max(VALUE_DELTA * 1.4826 * medianAbs(res), 1e-9);
    const w = res.map((v) => (Math.abs(v) <= cut ? 1 : cut / Math.abs(v)));
    const Xw = X.map((x, i) => x.map((v) => v * Math.sqrt(w[i])));
    const yw = y.map((v, i) => v * Math.sqrt(w[i]));
    beta = ols(Xw, yw, VALUE_RIDGE);
  }
  return beta;
}

export const isPriced = (p: Proto): boolean =>
  p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX';

export function fitValue(s: Snap): ValueFit {
  const at = asOfMs(s);
  const priced = s.protocols.filter(isPriced);
  const dated = priced
    .filter((p) => ageDays(p, at) !== null)
    .sort((a, b) => a.slug.localeCompare(b.slug));
  const X = dated.map((p) => [1, Math.log(p.tvl_usd + 1)]);
  const y = dated.map((p) => Math.log(p.mcap_usd as number));
  const beta = robustFit(X, y);

  const catStats = (rows: number[], a: number, b: number): Map<string, { n: number; mean: number }> => {
    const g = new Map<string, number[]>();
    for (const i of rows) {
      const r = y[i] - (a + b * X[i][1]);
      const arr = g.get(dated[i].category) ?? [];
      arr.push(r);
      g.set(dated[i].category, arr);
    }
    const out = new Map<string, { n: number; mean: number }>();
    for (const [c, rs] of g) out.set(c, { n: rs.length, mean: rs.reduce((s, v) => s + v, 0) / rs.length });
    return out;
  };
  const shrink = (n: number) => n / (n + VALUE_KAPPA);

  const stats = catStats(dated.map((_, i) => i), beta[0], beta[1]);
  const all: OffsetRow[] = [...stats.entries()].map(([category, st]) => ({
    category, n: st.n,
    mean_residual: round(st.mean),
    shrink: round(shrink(st.n)),
    offset: round(st.mean * shrink(st.n)),
    multiple: round(Math.exp(st.mean * shrink(st.n))),
  }));
  const offsets = all.filter((o) => o.n >= VALUE_MIN_N)
    .sort((x, r) => r.n - x.n || x.category.localeCompare(r.category));
  const excluded = all.filter((o) => o.n < VALUE_MIN_N)
    .sort((x, r) => Math.abs(r.offset) - Math.abs(x.offset) || x.category.localeCompare(r.category));

  const off = new Map(offsets.map((o) => [o.category, o.offset]));
  const residual = (i: number, a: number, b: number, m: Map<string, number>): number =>
    y[i] - (a + b * X[i][1] + (m.get(dated[i].category) ?? 0));
  const res = dated.map((_, i) => residual(i, beta[0], beta[1], off));

  // Two-fold: fit and re-estimate offsets on one interleaved half, score the other.
  const twoRes: number[] = [];
  for (let f = 0; f < 2; f++) {
    const tr: number[] = [], te: number[] = [];
    dated.forEach((_, i) => (i % 2 === f ? te : tr).push(i));
    const bt = robustFit(tr.map((i) => X[i]), tr.map((i) => y[i]));
    const st = catStats(tr, bt[0], bt[1]);
    const m = new Map<string, number>();
    for (const [c, v] of st) if (v.n >= VALUE_MIN_N) m.set(c, v.mean * shrink(v.n));
    for (const i of te) twoRes.push(residual(i, bt[0], bt[1], m));
  }

  // Walk forward over the six listing blocks: train on older rows, score blocks 2-5.
  const blocks = walkBlocks(s);
  const blkOf = new Map(s.protocols.map((p, i) => [p.slug, blocks[i]]));
  const datedSlug = dated.map((p) => blkOf.get(p.slug) ?? 5);
  const wf: number[] = [];
  for (let b = 2; b < 6; b++) {
    const tr = dated.map((_, i) => i).filter((i) => datedSlug[i] < b);
    const te = dated.map((_, i) => i).filter((i) => datedSlug[i] === b);
    if (tr.length < 20 || !te.length) continue;
    const bt = robustFit(tr.map((i) => X[i]), tr.map((i) => y[i]));
    const st = catStats(tr, bt[0], bt[1]);
    const m = new Map<string, number>();
    for (const [c, v] of st) if (v.n >= VALUE_MIN_N) m.set(c, v.mean * shrink(v.n));
    for (const i of te) wf.push(residual(i, bt[0], bt[1], m));
  }

  const resSd = Math.sqrt(res.reduce((s, v) => s + v * v, 0) / Math.max(res.length, 1));

  return {
    a: round(beta[0]),
    b: round(beta[1]),
    n: dated.length,
    offsets,
    excluded,
    residual_sd: round(resSd, 4),
    rmse: round(rmse(res)),
    male: round(res.reduce((s, v) => s + Math.abs(v), 0) / Math.max(res.length, 1)),
    two_fold_rmse: round(rmse(twoRes)),
    walk_miss: round(Math.exp(medianAbs(wf)), 2),
    walk_rmse: round(Math.exp(rmse(wf)), 2),
    walk_p90: round(quantile(wf.map((v) => Math.exp(Math.abs(v))), 0.9), 2),
    priced: priced.length,
    undated: priced.length - dated.length,
  };
}

export interface TermTest {
  name: string;
  coef: number;
  two_fold_rmse: number;
  walk_miss: number;
  delta_two: number;
  delta_walk: number;
  verdict: 'rejected' | 'kept';
}

/**
 * Each extra term is added to the value line and the identical two-fold and walk-forward
 * measurements are rerun; a term ships only if it improves both, which none does.
 */
export function termTests(s: Snap, base: ValueFit): TermTest[] {
  const at = asOfMs(s);
  const priced = s.protocols.filter(isPriced);
  const dated = priced.filter((p) => ageDays(p, at) !== null).sort((a, b) => a.slug.localeCompare(b.slug));
  const blocks = walkBlocks(s);
  const blkOf = new Map(s.protocols.map((p, i) => [p.slug, blocks[i]]));
  const random = lcg(20261114);
  const placebo = new Map(dated.map((p) => [p.slug, random() * 2 - 1]));
  const terms: { name: string; f: (p: Proto) => number }[] = [
    { name: '7-day growth', f: (p) => (p.change_7d ?? 0) / 100 },
    { name: 'ln age', f: (p) => Math.log((ageDays(p, at) ?? AGE_UNKNOWN) + 1) },
    { name: 'chain count', f: (p) => p.chains.length },
    { name: 'placebo', f: (p) => placebo.get(p.slug) ?? 0 },
  ];
  return terms.map((term) => {
    const X = dated.map((p) => [1, Math.log(p.tvl_usd + 1), term.f(p)]);
    const y = dated.map((p) => Math.log(p.mcap_usd as number));
    const beta = robustFit(X, y);
    const offs = (rows: number[], bt: number[]): Map<string, number> => {
      const g = new Map<string, number[]>();
      for (const i of rows) {
        const r = y[i] - (bt[0] + bt[1] * X[i][1] + bt[2] * X[i][2]);
        g.set(dated[i].category, [...(g.get(dated[i].category) ?? []), r]);
      }
      const m = new Map<string, number>();
      for (const [c, rs] of g) if (rs.length >= VALUE_MIN_N) m.set(c, rs.reduce((a, b) => a + b, 0) / rs.length * shrinkOf(rs.length));
      return m;
    };
    const two: number[] = [];
    for (let f = 0; f < 2; f++) {
      const tr: number[] = [], te: number[] = [];
      dated.forEach((_, i) => (i % 2 === f ? te : tr).push(i));
      const bt = robustFit(tr.map((i) => X[i]), tr.map((i) => y[i]));
      const m = offs(tr, bt);
      for (const i of te) two.push(y[i] - (bt[0] + bt[1] * X[i][1] + bt[2] * X[i][2] + (m.get(dated[i].category) ?? 0)));
    }
    const wf: number[] = [];
    for (let b = 2; b < 6; b++) {
      const tr = dated.map((_, i) => i).filter((i) => (blkOf.get(dated[i].slug) ?? 5) < b);
      const te = dated.map((_, i) => i).filter((i) => (blkOf.get(dated[i].slug) ?? 5) === b);
      if (tr.length < 20 || !te.length) continue;
      const bt = robustFit(tr.map((i) => X[i]), tr.map((i) => y[i]));
      const m = offs(tr, bt);
      for (const i of te) wf.push(y[i] - (bt[0] + bt[1] * X[i][1] + bt[2] * X[i][2] + (m.get(dated[i].category) ?? 0)));
    }
    const twoRmse = round(rmse(two));
    const walkMiss = round(Math.exp(medianAbs(wf)), 2);
    const dTwo = round(twoRmse - base.two_fold_rmse);
    const dWalk = round(walkMiss - base.walk_miss, 2);
    return {
      name: term.name, coef: round(beta[2]),
      two_fold_rmse: twoRmse, walk_miss: walkMiss,
      delta_two: dTwo, delta_walk: dWalk,
      verdict: dTwo < 0 && dWalk < 0 ? 'kept' : 'rejected',
    };
  });
}

const shrinkOf = (n: number): number => n / (n + VALUE_KAPPA);

export const offsetOf = (fit: ValueFit, category: string): number =>
  fit.offsets.find((o) => o.category === category)?.offset ?? 0;

/** Point value in dollars, from the rounded shipped coefficients. */
export function valueOf(fit: ValueFit, p: Proto): number {
  return Math.round(Math.exp(fit.a + fit.b * Math.log(p.tvl_usd + 1) + offsetOf(fit, p.category)));
}

export interface PeerRow {
  slug: string;
  name: string;
  tvl: number;
  actual: number;
  pred: number;
  miss: number;
}

/**
 * Leave-one-out values for every dated priced row: each row is valued by a fit that never saw it,
 * so the miss column on the detail view is held out. 87 fits of an 86-row two-column line.
 */
export function valueLOO(s: Snap): PeerRow[] {
  const at = asOfMs(s);
  const dated = s.protocols.filter(isPriced)
    .filter((p) => ageDays(p, at) !== null)
    .sort((a, b) => a.slug.localeCompare(b.slug));
  const X = dated.map((p) => [1, Math.log(p.tvl_usd + 1)]);
  const y = dated.map((p) => Math.log(p.mcap_usd as number));
  return dated.map((p, i) => {
    const keep = dated.map((_, j) => j).filter((j) => j !== i);
    const beta = robustFit(keep.map((j) => X[j]), keep.map((j) => y[j]));
    const g = new Map<string, number[]>();
    for (const j of keep) {
      const r = y[j] - (beta[0] + beta[1] * X[j][1]);
      g.set(dated[j].category, [...(g.get(dated[j].category) ?? []), r]);
    }
    let off = 0;
    const rs = g.get(p.category) ?? [];
    if (rs.length >= VALUE_MIN_N) off = rs.reduce((a, b) => a + b, 0) / rs.length * shrinkOf(rs.length);
    const pred = Math.round(Math.exp(beta[0] + beta[1] * Math.log(p.tvl_usd + 1) + off));
    const actual = p.mcap_usd as number;
    return { slug: p.slug, name: p.name, tvl: p.tvl_usd, actual, pred, miss: Math.round(pred / actual * 100) / 100 };
  });
}

/** The four nearest priced rows by log TVL, the peers the detail view shows against a target. */
export function pricedPeers(loo: PeerRow[], target: { slug: string; tvl_usd: number }, n = 4): PeerRow[] {
  const lt = Math.log(target.tvl_usd + 1);
  return loo.filter((p) => p.slug !== target.slug)
    .sort((a, b) => Math.abs(Math.log(a.tvl + 1) - lt) - Math.abs(Math.log(b.tvl + 1) - lt) || a.slug.localeCompare(b.slug))
    .slice(0, n);
}


