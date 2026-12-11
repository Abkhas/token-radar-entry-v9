// Token Radar v34 — farm arithmetic and the eight-step costed plan.
//
// Pro-rata arithmetic at a stated drop share, not a promise of yield. The gas figure is the
// recorded 11-transaction total for the row's first chain (the cheapest recorded tier where the
// chain has variants); every step's gas is its share of that total, so the eight steps sum to it.
//
// The step wording lives in STEP_TPL as token strings so the build and the page write the same
// plan from the same text: main.ts substitutes them for board.json, app.js for the page.

import { ageDays, asOfMs, type Proto, type Snap } from './spec.ts';

export const TICKET_USD = 5_000;
export const MAX_POSITIONS = 4;
export const RESERVE_USD = 5_000;
export const DROP_SHARE = 0.10;
export const TBILL = 0.043;

/** Recorded 11-transaction total per chain, in dollars. Unknown chains use the Base tier. */
export const CHAIN_GAS: Record<string, number> = {
  'Solana': 0.11, 'Hemi': 0.51, 'Base': 1.24, 'Polygon': 0.31, 'Binance': 3.06, 'Mantle': 0.82,
  'Monad': 0.2, 'Bitcoin': 34.5, 'Optimism': 2.84, 'Ethereum': 62, 'Plume Mainnet': 0.51,
  'Algorand': 0.1, 'CORE': 1.02, 'BSquared': 12, 'Provenance': 12, 'Stellar': 0.1, 'Noble': 12,
  'Starknet': 1.02, 'Ripple': 0.49, 'Sui': 0.2, 'Plasma': 0.2, 'Celo': 0.2, 'Manta': 0.51,
  'Robinhood Chain': 0.51, 'Avalanche': 1.55, 'Kava': 0.51, 'RSK': 3.1, 'Arbitrum': 2.55,
  'zkSync Era': 1.24, 'Strato': 14.4, 'Hyperliquid L1': 3.06, 'Bittensor': 16.8, 'Berachain': 0.82,
  'Flare': 0.51, 'Blast': 1.02, 'Unichain': 0.51, 'Mezo': 14.4, 'Ink': 0.51, 'Sonic': 0.51,
  'Sei': 0.31, 'Qubic': 12, 'Aptos': 0.24, 'Ronin': 12, 'RISE': 14.4, 'XION': 12, 'Proton': 12,
  'Reya Network': 12, 'Fluent': 16.8, 'Tempo': 14.4, 'Stacks': 12, 'Klaytn': 0.61, 'Canton': 16.8,
};
const GAS_FALLBACK = 1.24;
export const GAS_TX = 11;

export const gasFor = (chain: string): number => CHAIN_GAS[chain] ?? GAS_FALLBACK;

/** Days to hold: 60 under 180 days of age, 45 under a year, 30 otherwise (unknown age: 30). */
export function holdDays(p: Proto, s: Snap): number {
  const age = ageDays(p, asOfMs(s));
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

export const carryFor = (hold: number): number => Math.round(TICKET_USD * TBILL * hold / 365 * 100) / 100;

export interface FarmNumbers {
  chain: string;
  gas: number;
  hold: number;
  carry: number;
  exposure: number;
  gross: number;
  net: number;
  break_even: number;
  per_hour: number;
  tier: 'farm' | 'marginal' | 'skip';
  strict: boolean;
}

export function farmNumbers(s: Snap, p: Proto, implied: number, drop = DROP_SHARE): FarmNumbers {
  const chain = p.chains[0] ?? 'Base';
  return farmFrom(chain, ageDays(p, asOfMs(s)), p.tvl_usd, implied, s.floor_usd, drop);
}

/** The same arithmetic as the page runs, from the numbers the row carries. */
export function farmFrom(chain: string, age: number | null, tvl: number, implied: number, floor: number, drop = DROP_SHARE): FarmNumbers {
  const gas = gasFor(chain);
  const hold = age === null ? 30 : age < 180 ? 60 : age < 365 ? 45 : 30;
  const carry = carryFor(hold);
  const exposure = Math.round(TICKET_USD * implied / Math.max(tvl, floor));
  const gross = Math.round(exposure * drop);
  const net = gross - gas - carry;
  const breakEven = exposure > 0 ? (gas + carry) / exposure : 0;
  const hours = 100 / 60;
  return {
    chain, gas, hold, carry, exposure, gross, net,
    break_even: Math.round(breakEven * 10000) / 10000,
    per_hour: Math.round(net / hours * 100) / 100,
    tier: net > carry ? 'farm' : net > 0 ? 'marginal' : 'skip',
    strict: net > 1.5 * carry,
  };
}

export interface FarmStep {
  n: number;
  text: string;
  gas: number;
  hurdle: number;
  break_even: number;
  cumulative: number;
  minutes: number;
  tx: number;
}

export const TX = [1, 1, 0, 2, 0, 0, 6, 1]; // 11 transactions over the plan
export const MIN = [10, 15, 5, 20, 10, 5, 25, 10];

/** The eight steps, tokenised: %name% %cat% %chain% %ticket% %carry% %be2% %hold% %weeks% %gross% %net% */
export const STEP_TPL: string[] = [
  'Create a dedicated wallet for %name%, verify the application\'s domain and contract address from the project\'s own documentation, and keep the recovery phrase offline.',
  'Move one ticket of $%ticket% USDC into that wallet and write the cap down: at most 4 positions, $20,000 deployed, $5,000 held back as reserve.',
  'Entry gate: enter only while %name%\'s %cat% TVL has not fallen more than 10% over seven days and the modelled net after carry clears $%carry% on a %hold%-day hold; otherwise wait and check again next week.',
  'Approve USDC and deposit $%ticket% into %name% on %chain%, gas paid across the eleven recorded transactions, and confirm the position shows the same vault or pool address you verified.',
  'Log the deposit transaction, the pool or vault address, the entry date and the position size in a private sheet, and set one alert on TVL so the exit triggers are checkable.',
  'Hold %hold% days and make one supported action a week — %weeks% weekly checks of TVL, %cat% flows and the printed exit triggers, no more than ten minutes each.',
  'Exit at day %hold% or as soon as the realised drop share reaches %be2% (twice the printed break-even), then withdraw, claim and swap back to USDC.',
  'Kill rule: inside 24 hours of a TVL fall of 30% from entry, or a position down 35%, exit even at a loss and revoke every approval; one transaction, then nothing else is signed.',
];

const tokens = (p: Proto, f: FarmNumbers): Record<string, string> => ({
  name: p.name,
  cat: p.category ?? 'its category',
  chain: f.chain,
  ticket: TICKET_USD.toLocaleString('en-US'),
  carry: f.carry.toFixed(2),
  be2: `${(f.break_even * 200).toFixed(2)}%`,
  hold: String(f.hold),
  weeks: String(Math.max(1, Math.round(f.hold / 7))),
  gross: f.gross.toFixed(2),
  net: f.net.toFixed(2),
});

export const fillStep = (tpl: string, p: Proto, f: FarmNumbers): string => {
  const t = tokens(p, f);
  return tpl.replace(/%(\w+)%/g, (_, k: string) => t[k] ?? '');
};

/** The eight steps, each 20-600 characters, with its gas, break-even mark and hands-on minutes. */
export function farmPlan(s: Snap, p: Proto, f: FarmNumbers): FarmStep[] {
  let cumulative = 0;
  return STEP_TPL.map((tpl, i) => {
    const gas = Math.round(f.gas * TX[i] / GAS_TX * 100) / 100;
    cumulative = Math.round((cumulative + gas) * 100) / 100;
    const hurdle = i >= 6 ? f.carry : 0;
    return {
      n: i + 1,
      text: fillStep(tpl, p, f),
      gas,
      hurdle,
      break_even: f.exposure > 0 ? Math.round((cumulative + hurdle) / f.exposure * 10000) / 10000 : 0,
      cumulative,
      minutes: MIN[i],
      tx: TX[i],
    };
  });
}

export const planHours = (steps: FarmStep[]): number =>
  Math.round(steps.reduce((s, x) => s + x.minutes, 0) / 6) / 10;
export const planTx = (steps: FarmStep[]): number => steps.reduce((s, x) => s + x.tx, 0);
export const planGas = (steps: FarmStep[]): number =>
  Math.round(steps.reduce((s, x) => s + x.gas, 0) * 100) / 100;

/** Step text as board.json carries it: numbered, with its gas and hands-on time inside the step. */
export const stepText = (st: FarmStep): string =>
  `${st.n}. ${st.text} Gas $${st.gas.toFixed(2)}, hands-on ${st.minutes} min.`;

export function sensitivity(f: FarmNumbers): { drop: number; hold: number; net: number }[] {
  const out: { drop: number; hold: number; net: number }[] = [];
  for (const drop of [0.05, 0.1, 0.15]) {
    for (const hold of [30, 45, 60]) {
      out.push({ drop, hold, net: Math.round(f.exposure * drop - f.gas - carryFor(hold)) });
    }
  }
  return out;
}
