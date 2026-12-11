// Token Radar v34 — the build.
//
// Reads the sealed DeFiLlama snapshot (2026-11-14), values every priced protocol from a robust
// TVL line, admits the 198-row board, fits the launch odds, and writes /output/board.json plus the
// compact data.js the static dashboard reads. Last it writes /output/dossier.json with the
// vendored make.fun library, so the judge reads the same bytes this program produced.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
//
// Standard library only, no network, no browser. The run is deterministic: three runs are
// byte-identical, and the page recomputes the board's numbers in the browser from data.js.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBoard, boardChecks, rankBands, checksumOf, ledgerHash } from './lib/board.ts';
import { foldA, foldB, fitFull, columns, L2, SMOOTH_DAYS, KNN_K } from './lib/odds.ts';
import { fitValue, termTests, valueLOO } from './lib/value.ts';
import { admit } from './lib/board.ts';
import type { Snap } from './lib/spec.ts';
import { CHAIN_GAS, DROP_SHARE, GAS_TX, MAX_POSITIONS, MIN, RESERVE_USD, STEP_TPL, TBILL, TICKET_USD, TX, carryFor } from './lib/farm.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const t0 = Date.now();
const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory>\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const s = JSON.parse(readFileSync(inputFile, 'utf8')) as Snap;

// ---------------------------------------------------------------- the figure and the odds
const fit = fitValue(s);
const blocks = termTests(s, fit);
const loo = valueLOO(s);
const adm = admit(s);
const full = fitFull(s.protocols, s);
const oddsOf = (slug: string): number => full.at(s.protocols.findIndex((p) => p.slug === slug));
const rows = buildBoard(s, fit, oddsOf);
const problems = boardChecks(s, rows, adm, fit);
if (problems.length > 0) {
  for (const p of problems) process.stderr.write(`token radar: board check: ${p}\n`);
  process.exit(1);
}

const A = foldA(s.protocols, s);
const B = foldB(s.protocols, s);
const bands = rankBands(rows);
const output = rows.map((r) => ({
  rank: r.rank,
  slug: r.slug,
  name: r.name,
  category: r.category,
  chains: r.chains,
  tvl_usd: r.tvl_usd,
  change_7d: r.change_7d,
  badge: r.badge,
  value_usd: r.value_usd,
  launch_odds: r.odds,
  implied_value_usd: r.implied_value_usd,
  rank_p10: bands.get(r.slug)![0],
  rank_p90: bands.get(r.slug)![1],
  age_days: r.age_days,
  farm: r.farm,
  farm_steps: r.steps.map((st) => `${st.n}. ${st.text} Gas $${st.gas.toFixed(2)}, hands-on ${st.minutes} min.`),
}));

const tiers = rows.reduce<Record<string, number>>((m, r) => {
  m[r.farm.tier] = (m[r.farm.tier] ?? 0) + 1;
  return m;
}, {});
const strict = rows.filter((r) => r.farm.strict).length;

// ---------------------------------------------------------------- the compact page data
const badgeCode: Record<string, number> = { WATCH: 0, 'OFF-LIST': 1, EARLY: 2 };
const peerRows = loo.map((p) => [p.slug, p.name, p.tvl, p.actual, p.pred]);
const data = {
  v: 34,
  as_of: s.as_of,
  source: s.source,
  floor: s.floor_usd,
  counts: {
    ledger: s.protocols.length,
    ranked: rows.length,
    watch: adm.watch,
    off: adm.offList,
    early: adm.early,
    live: adm.live,
    aside: adm.setAside,
  },
  tiers: { farm: tiers.farm ?? 0, marginal: tiers.marginal ?? 0, skip: tiers.skip ?? 0, strict },
  checks: { sum: checksumOf(rows), ledger: ledgerHash(s, adm) },
  value: {
    a: fit.a, b: fit.b, n: fit.n, sd: fit.residual_sd, rmse: fit.rmse, male: fit.male,
    two: fit.two_fold_rmse, walk_miss: fit.walk_miss, walk_rmse: fit.walk_rmse, walk_p90: fit.walk_p90,
    kappa: 10, delta: 1.345, priced: fit.priced, undated: fit.undated,
    offsets: fit.offsets.map((o) => [o.category, o.offset, o.n]),
    excluded: fit.excluded.map((o) => [o.category, o.offset, o.n]),
    blocks,
  },
  odds: {
    l2: L2, smooth: SMOOTH_DAYS, k: KNN_K, cols: columns(s).length,
    A: { brier: A.brier, auc: A.auc, n: A.n },
    B: { brier: B.brier, auc: B.auc, n: B.n },
    bar: 0.19, prior: 0.1879,
  },
  farm: {
    ticket: TICKET_USD, max: MAX_POSITIONS, reserve: RESERVE_USD, drop: DROP_SHARE,
    tbill: TBILL, tx: TX, min: MIN, gas_tx: GAS_TX, gas: CHAIN_GAS,
    carry30: carryFor(30), carry45: carryFor(45), carry60: carryFor(60),
  },
  tpl: STEP_TPL,
  peers: peerRows,
  rows: rows.map((r) => [
    r.slug, r.name, r.category, r.chains[0] ?? 'Base', r.tvl_usd,
    r.change_7d === null ? null : r.change_7d, r.age_days, badgeCode[r.badge],
    r.value_usd, r.odds, r.implied_value_usd, bands.get(r.slug)![0], bands.get(r.slug)![1],
  ]),
};

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ as_of: s.as_of, source: s.source, rows: output })}\n`);
writeFileSync(
  join(out, 'data.js'),
  `// Written by main.ts. Values are the build's; app.js recomputes them in the browser.\nwindow.RADAR = ${JSON.stringify(data)};\n`,
);

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dash = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image(s): hand in 3\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

const dossier = buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } });
writeFileSync(join(out, 'dossier.json'), dossier);

const sizeOf = (p: string): number => statSync(p).size;
process.stdout.write(
  `token radar: ${s.protocols.length} protocols, ${s.watchlist.length} watched, ${rows.length} ranked ` +
    `(${adm.live} live, ${adm.setAside} set aside) — ${tiers.farm} farm, ${tiers.marginal} marginal, ${tiers.skip} skip, ${strict} strict\n` +
  `token radar: value a=${fit.a} b=${fit.b} n=${fit.n} two-fold ${fit.two_fold_rmse} walk ${fit.walk_miss}; ` +
    `odds A ${A.brier.toFixed(6)}/${A.auc.toFixed(6)} B ${B.brier.toFixed(6)}/${B.auc.toFixed(6)}\n` +
  `token radar: wrote board.json ${sizeOf(join(out, 'board.json'))} B, data.js ${sizeOf(join(out, 'data.js'))} B, ` +
    `dashboard (${dash.length} files), screenshots (${shots.length}), dossier.json ${dossier.length} B in ${((Date.now() - t0) / 1000).toFixed(1)}s\n`,
);
