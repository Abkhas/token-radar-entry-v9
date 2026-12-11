// Token Radar v34 — snapshot types, age helpers and the 58-column odds design family.

import { medianEven } from './stat.ts';

export interface Proto {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snap {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Proto[];
  watchlist: string[];
}

export const AGE_UNKNOWN = 365;
export const MIN_CAT_N = 4;

export const asOfMs = (s: Snap): number => Date.parse(s.as_of + 'T00:00:00Z');

export function ageDays(p: Proto, at: number): number | null {
  if (!p.listed_at) return null;
  const t = Date.parse(p.listed_at + 'T00:00:00Z');
  if (!Number.isFinite(t)) return null;
  return Math.round((at - t) / 86400000);
}

export interface OddsDesign {
  rows: Proto[];
  X: number[][];
  y: number[];
  names: string[];
  dated: boolean[];
}

/** The reference column set: TVL quintiles, watchlist, undated, age quartiles, growth sign,
 *  arithmetic trail shares, watchlist size slope, category and chain blocks. 58 columns. */
export function buildOdds(s: Snap): OddsDesign {
  const at = asOfMs(s);
  const watch = new Set(s.watchlist);
  const P = s.protocols;
  const lnT = P.map((p) => Math.log(p.tvl_usd + 1));
  const age = P.map((p) => ageDays(p, at));
  const ageImp = age.map((a) => (a === null ? AGE_UNKNOWN : a));
  const y = P.map((p) => (p.symbol !== null ? 1 : 0));

  const cuts = (vals: number[], qs: number[]): number[] => {
    const sorted = [...vals].sort((a, b) => a - b);
    return qs.map((q) => sorted[Math.floor((sorted.length - 1) * q)]);
  };
  const tvlCuts = cuts(lnT, [0.2, 0.4, 0.6, 0.8]);
  const ageCuts = cuts(ageImp, [0.25, 0.5, 0.75]);
  const binOf = (v: number, cs: number[]): number => {
    let b = 0;
    for (const c of cs) if (v > c) b++;
    return b;
  };
  const share = (arr: number[], v: number): number => {
    if (!arr.length) return 0;
    let le = 0;
    for (const z of arr) if (z <= v) le++;
    return le / arr.length;
  };

  const byChain = new Map<string, number[]>();
  const byCat = new Map<string, number[]>();
  const byCatAge = new Map<string, number[]>();
  const byCatChg = new Map<string, number[]>();
  P.forEach((p, i) => {
    for (const c of p.chains) {
      const arr = byChain.get(c) ?? [];
      arr.push(lnT[i]);
      byChain.set(c, arr);
    }
    (byCat.get(p.category) ?? byCat.set(p.category, []).get(p.category)!).push(lnT[i]);
    (byCatAge.get(p.category) ?? byCatAge.set(p.category, []).get(p.category)!).push(ageImp[i]);
    if (p.change_7d !== null)
      (byCatChg.get(p.category) ?? byCatChg.set(p.category, []).get(p.category)!).push(p.change_7d);
  });

  const catCount = new Map<string, number>();
  for (const p of P) catCount.set(p.category, (catCount.get(p.category) ?? 0) + 1);
  const cats = [...catCount.entries()]
    .filter(([, n]) => n >= MIN_CAT_N)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([c]) => c);

  const chCount = new Map<string, number>();
  for (const p of P) for (const c of new Set(p.chains)) chCount.set(c, (chCount.get(c) ?? 0) + 1);
  const chains = [...chCount.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12)
    .map(([c]) => c);

  const names: string[] = [
    'intercept', 'tvl_q1', 'tvl_q2', 'tvl_q3', 'tvl_q4', 'tvl_q5', 'watchlist', 'undated',
    'age_q1', 'age_q2', 'age_q3', 'age_q4', 'growth_above_cat', 'growth_level',
    'chain_pct', 'cat_pct', 'cat_age_pct', 'watch_x_ln_tvl',
  ];
  for (let i = 1; i < cats.length; i++) names.push('cat:' + cats[i]);
  for (let i = 1; i < chains.length; i++) names.push('chain:' + chains[i]);

  const X: number[][] = P.map((p, i) => {
    const row: number[] = [1];
    const tb = binOf(lnT[i], tvlCuts);
    for (let b = 0; b < 5; b++) row.push(b === tb ? 1 : 0);
    row.push(watch.has(p.slug) ? 1 : 0);
    row.push(p.listed_at === null ? 1 : 0);
    const ab = binOf(ageImp[i], ageCuts);
    for (let b = 0; b < 4; b++) row.push(b === ab ? 1 : 0);
    const med = medianEven(byCatChg.get(p.category) ?? []);
    row.push(p.change_7d !== null && p.change_7d > med ? 1 : 0);
    row.push(p.change_7d === null ? 0 : p.change_7d / 100);
    row.push(share(byChain.get(p.chains[0]) ?? [lnT[i]], lnT[i]));
    row.push(share(byCat.get(p.category) ?? [lnT[i]], lnT[i]));
    row.push(share(byCatAge.get(p.category) ?? [ageImp[i]], ageImp[i]));
    row.push(watch.has(p.slug) ? lnT[i] : 0);
    const ci = cats.indexOf(p.category);
    for (let c = 1; c < cats.length; c++) row.push(ci === c ? 1 : 0);
    for (let c = 1; c < chains.length; c++) row.push(p.chains.includes(chains[c]) ? 1 : 0);
    return row;
  });

  if (names.length !== X[0].length) throw new Error(`design column count ${X[0].length} != names ${names.length}`);
  return { rows: P, X, y, names, dated: P.map((p) => p.listed_at !== null) };
}
