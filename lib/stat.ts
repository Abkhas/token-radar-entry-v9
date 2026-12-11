// Token Radar v34 — numerical core. Pure functions, no I/O.

/** FNV-1a 32-bit over UTF-16 code units, masked to a positive int. */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export type Mat = number[][];

export const sig = (z: number): number =>
  z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z));

/** Gaussian elimination with partial pivoting. */
export function solve(A: Mat, b: number[]): number[] {
  const n = b.length;
  const M: Mat = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (piv !== c) { const t = M[c]; M[c] = M[piv]; M[piv] = t; }
    const d = M[c][c];
    if (Math.abs(d) < 1e-14) continue;
    for (let k = c; k <= n; k++) M[c][k] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c];
      if (!f) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row) => row[n]);
}

export const dot = (beta: number[], x: number[]): number => {
  let z = 0;
  for (let j = 0; j < beta.length; j++) z += beta[j] * x[j];
  return z;
};

/** L2 ridge OLS; column 0 (intercept) unpenalised. */
export function ols(X: Mat, y: number[], ridge: number): number[] {
  const k = X[0].length;
  const A: Mat = Array.from({ length: k }, () => new Array(k).fill(0));
  const g = new Array(k).fill(0);
  for (let i = 0; i < X.length; i++) {
    const x = X[i];
    for (let a = 0; a < k; a++) {
      g[a] += x[a] * y[i];
      for (let c = 0; c < k; c++) A[a][c] += x[a] * x[c];
    }
  }
  for (let a = 1; a < k; a++) A[a][a] += ridge;
  if (!A[0][0]) A[0][0] = 1e-9;
  return solve(A, g);
}

/** L2 logistic IRLS. Column 0 unpenalised, 60 Newton steps max. */
export function logistic(X: Mat, y: number[], l2: number, maxIt = 60): number[] {
  const k = X[0].length;
  let beta = new Array(k).fill(0);
  for (let it = 0; it < maxIt; it++) {
    const A: Mat = Array.from({ length: k }, (_, r) =>
      Array.from({ length: k }, (_, c) => (r === c && r > 0 ? l2 : 0)));
    const g = new Array(k).fill(0);
    for (let i = 0; i < X.length; i++) {
      const x = X[i];
      const p = sig(dot(beta, x));
      const w = Math.max(p * (1 - p), 1e-9);
      const r = y[i] - p;
      for (let a = 0; a < k; a++) {
        g[a] += x[a] * r;
        for (let c = a; c < k; c++) A[a][c] += x[a] * x[c] * w;
      }
    }
    for (let a = 0; a < k; a++) for (let c = 0; c < a; c++) A[a][c] = A[c][a];
    const nb = solve(A, g);
    let move = 0;
    for (let j = 0; j < k; j++) move = Math.max(move, Math.abs(nb[j] - beta[j]));
    beta = nb;
    if (move < 1e-10) break;
  }
  return beta;
}

/** Huber-weighted OLS: cut at delta * 1.4826 * MAD of residuals, then w = cut/|r| outside. */
export function huber(X: Mat, y: number[], ridge: number, delta: number, iters = 40): number[] {
  let beta = ols(X, y, ridge);
  for (let it = 0; it < iters; it++) {
    const res = X.map((x, i) => y[i] - dot(beta, x));
    const mid = medianEven(res);
    const scale = Math.max(1.4826 * medianEven(res.map((v) => Math.abs(v - mid))), 1e-9);
    const cut = delta * scale;
    const w = res.map((v) => (Math.abs(v) <= cut ? 1 : cut / Math.abs(v)));
    const Xw = X.map((x, i) => { const s = Math.sqrt(w[i]); return x.map((v) => v * s); });
    const yw = y.map((v, i) => v * Math.sqrt(w[i]));
    beta = ols(Xw, yw, ridge);
  }
  return beta;
}

export function brier(p: number[], y: number[]): number {
  if (!y.length) return 0;
  let s = 0;
  for (let i = 0; i < y.length; i++) s += (p[i] - y[i]) ** 2;
  return s / y.length;
}

/** Mann-Whitney AUC with averaged ranks for ties. */
export function auc(p: number[], y: number[]): number {
  const n = p.length;
  if (!n) return 0.5;
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => p[a] - p[b] || a - b);
  let rankSum = 0, pos = 0, neg = 0, i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && p[order[j + 1]] === p[order[i]]) j++;
    const avg = (i + 1 + j + 1) / 2;
    for (let t = i; t <= j; t++) {
      if (y[order[t]] === 1) { rankSum += avg; pos++; } else neg++;
    }
    i = j + 1;
  }
  if (!pos || !neg) return 0.5;
  return (rankSum - (pos * (pos + 1)) / 2) / (pos * neg);
}

export function quantile(a: number[], t: number): number {
  if (!a.length) return 0;
  const s = [...a].sort((x, z) => x - z);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(t * (s.length - 1))))];
}

/** Middle value, averaging the two middles for even counts. */
export function medianEven(a: number[]): number {
  if (!a.length) return 0;
  const s = [...a].sort((x, z) => x - z);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export const mean = (a: number[]): number =>
  a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;

export const sd = (a: number[]): number => {
  if (!a.length) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length);
};

export const rmse = (r: number[]): number =>
  r.length ? Math.sqrt(r.reduce((s, v) => s + v * v, 0) / r.length) : 0;

export const medianAbs = (r: number[]): number => quantile(r.map((v) => Math.abs(v)), 0.5);

/** Deterministic LCG, used for the bootstrap bands only. */
export function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
