// Token Radar v34 — the bw90 token-odds model and its honest folds.
//
// Recipe (Phase 1f row `bw90`, 06-evidence/phase1f-search.json in token-radar-entry-v7):
//   reference 58-column design (age quartiles replaced by one ln-age column at bandwidth 90 days)
//   + k-NN k=50 rate as a standardised feature column
//   + L2 logistic ridge at fixed lambda 10
//   + Platt calibration on inner-3-fold out-of-fold logits.
// Fold A is 5-fold cross-fit on fnv1a(slug) % 5; fold B is six listing-date blocks, train on
// older blocks and score blocks 2-5. Everything (standardisation, k-NN order, calibration) is
// rebuilt inside every training set.

import { auc, brier, dot, fnv1a, logistic, sig } from './stat.ts';
import { AGE_UNKNOWN, ageDays, asOfMs, buildOdds, type Proto, type Snap } from './spec.ts';

export const L2 = 10;
export const SMOOTH_DAYS = 90;
export const KNN_K = 50;

export interface Fitted {
  rowOf: (i: number) => number[];
  beta: number[];
  A: number;
  C: number;
  at: (i: number) => number;
}

export interface Score {
  brier: number;
  auc: number;
  n: number;
  pos: number;
  ids: number[];
  p: number[];
  y: number[];
}

const scoreOf = (ids: number[], pred: (i: number) => number, y: number[]): Score => {
  const p = ids.map(pred);
  const yy = ids.map((i) => y[i]);
  return { brier: brier(p, yy), auc: auc(p, yy), n: ids.length, pos: yy.reduce((s, v) => s + v, 0), ids, p, y: yy };
};

/** Platt scaling: Newton on the two parameters over out-of-fold logits. */
export function plattFit(scores: Map<number, number>, y: number[]): { A: number; C: number } {
  let A = 1, C = 0;
  for (let it = 0; it < 60; it++) {
    let g1 = 0, g2 = 0, h11 = 1e-6, h12 = 0, h22 = 1e-6;
    for (const [i, z] of scores) {
      const q = sig(z * A + C);
      const e = q - y[i];
      g1 += e * z;
      g2 += e;
      const h = q * (1 - q);
      h11 += h * z * z;
      h12 += h * z;
      h22 += h;
    }
    const det = h11 * h22 - h12 * h12;
    if (Math.abs(det) < 1e-14) break;
    const d1 = (h22 * g1 - h12 * g2) / det;
    const d2 = (h11 * g2 - h12 * g1) / det;
    A -= d1;
    C -= d2;
    if (Math.abs(d1) + Math.abs(d2) < 1e-12) break;
  }
  return { A, C };
}

/** Base design with the four age quartile dummies swapped for ln(max(age,1)+shift). */
export function smoothAge(rows: Proto[], s: Snap, shift: number): number[][] {
  const base = buildOdds(s);
  const at = asOfMs(s);
  const drop = ['age_q1', 'age_q2', 'age_q3', 'age_q4'].map((n) => base.names.indexOf(n));
  if (drop.some((i) => i < 0)) throw new Error('age quartiles missing from design');
  const keep = base.names.map((_, i) => i).filter((i) => !drop.includes(i));
  const idx = new Map(base.rows.map((p, i) => [p.slug, i]));
  return rows.map((p) => {
    const i = idx.get(p.slug);
    if (i === undefined) throw new Error('row not in design: ' + p.slug);
    const age = ageDays(p, at) ?? AGE_UNKNOWN;
    return [...keep.map((j) => base.X[i][j]), Math.log(Math.max(age, 1) + shift)];
  });
}

interface Knn {
  order: number[][];
  y: number[];
}

/** k-NN order for every row against the training rows: z-scored ln TVL, age, 7d change, +1
 *  for a category mismatch. Training rows never count themselves. */
function knnOrder(rows: Proto[], tr: number[], at: number): Knn {
  const lnT = rows.map((p) => Math.log(p.tvl_usd + 1));
  const age = rows.map((p) => ageDays(p, at) ?? AGE_UNKNOWN);
  const chg = rows.map((p) => p.change_7d ?? 0);
  const z = (v: number[]): number[] => {
    const vs = tr.map((i) => v[i]);
    const mu = vs.reduce((a, b) => a + b, 0) / Math.max(vs.length, 1);
    const sdv = Math.sqrt(vs.reduce((a, b) => a + (b - mu) ** 2, 0) / Math.max(vs.length, 1)) || 1;
    return v.map((x) => (x - mu) / sdv);
  };
  const z0 = z(lnT), z1 = z(age), z2 = z(chg);
  const order = rows.map((p, i) => {
    const scored = tr.map((j) => ({
      j,
      d: (z0[i] - z0[j]) ** 2 + (z1[i] - z1[j]) ** 2 + ((z2[i] - z2[j]) / 100) ** 2
        + (p.category === rows[j].category ? 0 : 1),
    }));
    scored.sort((a, b) => a.d - b.d || a.j - b.j);
    return scored.map((e) => e.j);
  });
  return { order, y: rows.map((p) => (p.symbol !== null ? 1 : 0)) };
}

const knnRate = (nb: Knn, k: number) => (i: number): number => {
  let pos = 0, seen = 0;
  for (const j of nb.order[i]) {
    if (j === i) continue;
    pos += nb.y[j];
    seen++;
    if (seen === k) break;
  }
  return seen ? (pos + 1) / (seen + 2) : 0.5;
};

/** Fit on one training set; returns a row builder that scores any row index. */
export function fitOn(rows: Proto[], s: Snap, tr: number[]): Fitted {
  const base = smoothAge(rows, s, SMOOTH_DAYS);
  const nb = knnOrder(rows, tr, asOfMs(s));
  const raw = knnRate(nb, KNN_K);
  const vs = tr.map(raw);
  const mu = vs.reduce((a, b) => a + b, 0) / Math.max(vs.length, 1);
  const sdv = Math.sqrt(vs.reduce((a, b) => a + (b - mu) ** 2, 0) / Math.max(vs.length, 1)) || 1;
  const rowOf = (i: number): number[] => [...base[i], (raw(i) - mu) / sdv];
  const y = rows.map((p) => (p.symbol !== null ? 1 : 0));
  const beta = logistic(tr.map(rowOf), tr.map((i) => y[i]), L2, 60);

  const inner = (i: number) => fnv1a(rows[i].slug + '#i') % 3;
  const oof = new Map<number, number>();
  for (let g = 0; g < 3; g++) {
    const sub = tr.filter((i) => inner(i) !== g);
    if (sub.length < 30) continue;
    const bb = logistic(sub.map(rowOf), sub.map((i) => y[i]), L2, 60);
    for (const i of tr) if (inner(i) === g) oof.set(i, dot(bb, rowOf(i)));
  }
  const { A, C } = plattFit(oof, y);
  return { rowOf, beta, A, C, at: (i: number) => sig(dot(beta, rowOf(i)) * A + C) };
}

export const columns = (s: Snap): string[] => {
  const d = buildOdds(s);
  return [...d.names.filter((n) => !n.startsWith('age_q')), 'ln_age_days', `knn_rate_${KNN_K}`];
};

/** Six equal listing-date blocks over the full snapshot; undated rows sort last. */
export function walkBlocks(s: Snap): number[] {
  const idx = s.protocols.map((_, i) => i);
  idx.sort((a, b) => {
    const la = s.protocols[a].listed_at ? Date.parse(s.protocols[a].listed_at!) : Infinity;
    const lb = s.protocols[b].listed_at ? Date.parse(s.protocols[b].listed_at!) : Infinity;
    if (la !== lb) return la - lb;
    return s.protocols[a].slug.localeCompare(s.protocols[b].slug);
  });
  const blk = new Array(s.protocols.length).fill(0);
  idx.forEach((r, k) => { blk[r] = Math.min(5, Math.floor((k * 6) / s.protocols.length)); });
  return blk;
}

export function foldA(rows: Proto[], s: Snap): Score {
  const ids = rows.map((_, i) => i);
  const fold = rows.map((p) => fnv1a(p.slug) % 5);
  const pred = new Map<number, number>();
  for (let f = 0; f < 5; f++) {
    const tr = ids.filter((i) => fold[i] !== f);
    const m = fitOn(rows, s, tr);
    for (const i of ids) if (fold[i] === f) pred.set(i, m.at(i));
  }
  return scoreOf(ids, (i) => pred.get(i)!, rows.map((p) => (p.symbol !== null ? 1 : 0)));
}

export function foldB(rows: Proto[], s: Snap): Score {
  const blocks = walkBlocks(s);
  const bySlug = new Map(s.protocols.map((p, i) => [p.slug, blocks[i]]));
  const blk = rows.map((p) => bySlug.get(p.slug) ?? 5);
  const ids = rows.map((_, i) => i);
  const pred = new Map<number, number>();
  for (let b = 2; b < 6; b++) {
    const tr = ids.filter((i) => blk[i] < b);
    const te = ids.filter((i) => blk[i] === b);
    if (!te.length) continue;
    const m = fitOn(rows, s, tr);
    for (const i of te) pred.set(i, m.at(i));
  }
  const scored = [...pred.keys()].sort((a, b) => a - b);
  return scoreOf(scored, (i) => pred.get(i)!, rows.map((p) => (p.symbol !== null ? 1 : 0)));
}

/** Full-population fit: the odds the board ranks on. Fold numbers above are the honest ones. */
export function fitFull(rows: Proto[], s: Snap): Fitted {
  return fitOn(rows, s, rows.map((_, i) => i));
}
