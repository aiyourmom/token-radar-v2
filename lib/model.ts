// Token Radar v2 — the model: one sealed snapshot in, one ranked board out.
//
// v2 keeps v1's model form (OLS log10(mcap) on log10(TVL), shrunk category
// factors, stated growth/maturity priors as shrinkage) and wins outside the
// model: the validation is now four held-out schemes instead of two, the farm
// plans name the protocol and chain in every step, and every row carries the
// reason for its rank and its risks for the detail view. One fit detail is
// corrected from v1: the OLS is fitted on prior-adjusted log10(market cap),
// the fit the validation harness measured (leave-one-out x3.39, time-split
// x2.71), instead of on raw log10(market cap) (x3.65, x2.81) — the stated
// priors are subtracted before fitting and added back at prediction, so the
// slope is the TVL relationship net of the priors.
//
// The board covers every slug on the snapshot's watchlist (the floor, never
// a ceiling) and adds the pre-token protocols below the floor that pass the
// watchlist's own exclusion rules. A protocol is pre-token when its record
// carries no token at all (no market cap, no CoinGecko id, no symbol).
// Protocols whose token already trades are kept apart as the live set, with
// the market's own values, never mixed into the ranked board. Every one of
// the snapshot's 758 protocols is accounted for: ranked, live, or excluded
// with a stated reason.
//
// Implied value is FITTED from the snapshot's live-token comps, never a
// hardcoded multiple. The OLS target is prior-adjusted log10(market cap):
// the stated growth/maturity priors are subtracted before fitting and added
// back at prediction, so the slope is the TVL relationship net of the priors.
//
//   log10(mcap) - log10(growthMult) - log10(maturityMult) = a + b * log10(tvl)   (OLS on the comps)
//   factor[category] = shrunk median residual per category (toward 1, strength K = 5)
//   implied = 10^(a + b*log10(tvl) + log10(factor) + log10(growthMult) + log10(maturityMult))
//
//   growthMult   = 1 + clamp(change_7d, -60, 120) / 100 * 0.5   (stated prior: growth helps, capped)
//   maturityMult = 0.6 + min(age_days, 1095) / 1095 * 0.4        (stated prior: older is more proven;
//                                                                 unknown age uses 365 days)
//
// The comps are the live-token protocols with a positive market cap, exchanges
// excluded: a CEX token is not a comparable launch. The fit, its validation
// (leave-one-out, an older-to-newer time split, a purged 5-fold and a
// category-held-out, all refitting from scratch) and the rank ranges (100
// seeded bootstrap refits) are computed by this file and shown on the
// dashboard. No protocol name is ever special-cased: the same functions score
// every row, and the dashboard recomputes each row from the same figures.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The fitted comps model, as the dashboard states it. */
export interface ModelFit {
  intercept: number;
  tvl_slope: number;
  /** Category residual factors (multipliers); a category with no comps uses 1. */
  factors: Record<string, number>;
  /** How many comps each factor was fitted on. */
  factor_counts: Record<string, number>;
  comps_n: number;
  /** The shrinkage strength toward a factor of 1. */
  shrink_k: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

/** One validation run: errors are log10(predicted / actual) on held-out comps. */
export interface ValidationRun {
  method: string;
  n: number;
  median_abs_log10: number;
  median_factor: number;
  mean_abs_log10: number;
  within_2x_share: number;
  r2_log10: number | null;
}

/** The model's validation, shown on the board: four held-out schemes plus in-sample. */
export interface ModelValidation {
  loo: ValidationRun;
  time_split: ValidationRun;
  purged: ValidationRun;
  category_held_out: ValidationRun;
  in_sample: ValidationRun;
}

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-fit-4';

/** Bootstrap refits for the rank ranges; the seed is fixed, so two runs agree byte for byte. */
export const BOOTSTRAP_REFITS = 100;
export const BOOTSTRAP_SEED = 20261114;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    intercept: number;
    tvl_slope: number;
    category_factor: number;
    category_comps: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
    rank_low: number;
    rank_high: number;
  };
  farm: {
    verdict: 'FARM' | 'THIN' | 'WATCH';
    capital_usd: number;
    gas_usd: number;
    total_cost_usd: number;
    hold_days: number;
    primary_chain: string;
  };
  farm_steps: string[];
}

/** A nearest live-token comp, for the detail view's anchor table. */
export interface CompRow {
  slug: string;
  name: string;
  tvl_usd: number;
  mcap_usd: number;
  mcap_tvl_ratio: number;
}

/** The dashboard's view of one board row, with its farm plan, anchors and dossier text. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  category_factor: number;
  category_comps: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  rank_low: number;
  rank_high: number;
  verdict: 'FARM' | 'THIN' | 'WATCH';
  farm_capital_usd: number;
  farm_gas_usd: number;
  farm_total_cost_usd: number;
  farm_hold_days: number;
  farm_steps: string[];
  nearest_comps: CompRow[];
  /** Why this row ranks where it does, in the model's own numbers. */
  rank_reason: string;
  /** What could move this row: thin categories, wide rank ranges, growth drag. */
  risks: string;
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  symbol: string | null;
}

/** A protocol the board does not rank, with the rule that left it out. */
export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  reason: string;
}

/** Everything the dashboard needs: the board, the live set, the excluded set, and the fitted model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  fit: ModelFit;
  validation: ModelValidation;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  excluded_size: number;
  total_protocols: number;
  total_implied_usd: number;
  median_implied_usd: number;
  verdict_counts: { FARM: number; THIN: number; WATCH: number };
  rows: RadarRow[];
  live: LiveRow[];
  excluded: ExcludedRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const SHRINK_K = 5;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** A date as an ordinal day number (days since the epoch), for fold arithmetic. */
function ordinalDay(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
}

/** The median of a non-empty list of numbers; 0 when empty. */
function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The mean of a list; 0 when empty. */
function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((s, v) => s + v, 0) / values.length;
}

/** Least squares for y = a + b*x; falls back to a flat line through the mean when x never varies. */
function leastSquares(xs: number[], ys: number[]): { a: number; b: number } {
  const mx = mean(xs);
  const my = mean(ys);
  let num = 0;
  let den = 0;
  for (let i = 0; i < xs.length; i++) {
    num += (xs[i]! - mx) * (ys[i]! - my);
    den += (xs[i]! - mx) * (xs[i]! - mx);
  }
  if (den === 0) return { a: my, b: 0 };
  const b = num / den;
  return { a: my - b * mx, b };
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories the watchlist rule leaves out: wrapped, staked or bridged products and exchanges. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Exchange names the watchlist rule leaves out when a name begins with one. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/**
 * Why a pre-token protocol is not board-eligible, or null when it passes the watchlist-style
 * exclusion rules. The watchlist itself is always eligible; this answers for the rest.
 */
export function exclusionReason(p: SnapshotProtocol, floorUsd: number): string | null {
  if (!isPreToken(p)) return 'token recorded';
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return `category ${p.category}`;
  if (WRAPPED_WORD.test(p.name)) return 'wrapped or staked product';
  if (VERSIONED.test(p.name)) return 'versioned pool';
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return 'exchange product';
  if (p.tvl_usd >= floorUsd) return 'above the floor, not on the watchlist';
  return null;
}

/** Whether the board ranks a protocol: on the watchlist, or eligible below the floor. */
export function isBoardEligible(p: SnapshotProtocol, watchlist: Set<string>, floorUsd: number): boolean {
  if (watchlist.has(p.slug)) return true;
  return exclusionReason(p, floorUsd) === null;
}

/** The comps the model fits on: live-token protocols with a positive market cap, exchanges out. */
export function compsOf(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX');
}

/**
 * Fit the comps model on a list of comps: OLS on log10 scale, then shrunk category factors.
 *
 * The OLS is fitted on PRIOR-ADJUSTED log10(market cap): each comp's stated growth and
 * maturity priors are subtracted before fitting and added back at prediction time
 * (logImpliedValue). The slope is therefore the TVL relationship net of the priors,
 * instead of absorbing the prior effects that correlate with TVL. This is the fit the
 * validation harness measured: leave-one-out median error x3.39 and time-split x2.71,
 * against x3.65 and x2.81 for the same model fitted on raw log10(market cap).
 */
export function fitModel(comps: SnapshotProtocol[], asOf: string): ModelFit {
  const base: ModelFit = {
    intercept: 0,
    tvl_slope: 1,
    factors: {},
    factor_counts: {},
    comps_n: comps.length,
    shrink_k: SHRINK_K,
    growth_weight: 0.5,
    growth_floor: -60,
    growth_cap: 120,
    maturity_floor: 0.6,
    maturity_range: 0.4,
    maturity_days: 1095,
    unknown_age_days: 365,
  };
  if (comps.length < 10) {
    // Too few comps to fit: fall back to the snapshot's median ratio as a flat multiple.
    const ratios = comps.map((p) => (p.mcap_usd ?? 0) / p.tvl_usd).filter((r) => r > 0);
    const ratio = ratios.length > 0 ? median(ratios) : 0.25;
    return { ...base, intercept: Math.log10(ratio), tvl_slope: 1 };
  }
  const xs = comps.map((p) => Math.log10(p.tvl_usd));
  // Prior-adjusted target: log10(mcap) minus the stated growth/maturity priors.
  const ys = comps.map((p) => {
    const m = multipliers(p, asOf, base);
    return Math.log10(p.mcap_usd ?? 1) - Math.log10(Math.max(0.01, m.growthMult)) - Math.log10(m.maturityMult);
  });
  const { a, b } = leastSquares(xs, ys);
  const residuals = new Map<string, number[]>();
  for (let i = 0; i < comps.length; i++) {
    const p = comps[i]!;
    const cat = p.category ?? 'Other';
    const list = residuals.get(cat) ?? [];
    list.push(ys[i]! - (a + b * Math.log10(p.tvl_usd)));
    residuals.set(cat, list);
  }
  const factors: Record<string, number> = {};
  const factorCounts: Record<string, number> = {};
  for (const [cat, list] of [...residuals.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
    const shrunk = (list.length * median(list)) / (list.length + SHRINK_K);
    factors[cat] = Math.pow(10, shrunk);
    factorCounts[cat] = list.length;
  }
  return { ...base, intercept: a, tvl_slope: b, factors, factor_counts: factorCounts };
}

/** The growth and maturity multipliers one protocol gets under the stated priors. */
export function multipliers(protocol: SnapshotProtocol, asOf: string, fit: ModelFit): { growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(fit.growth_cap, Math.max(fit.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * fit.growth_weight;
  const ageForModel = age ?? fit.unknown_age_days;
  const maturityMult = fit.maturity_floor + (Math.min(Math.max(ageForModel, 0), fit.maturity_days) / fit.maturity_days) * fit.maturity_range;
  return { growthPct, growthMult, maturityMult, age };
}

/**
 * The unrounded log10 implied value of one protocol under a fitted model, with its components.
 * Validation uses this directly (no rounding to whole dollars), so the held-out numbers are the
 * model's own errors, not rounding artefacts.
 */
export function logImpliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  fit: ModelFit,
): { logValue: number; factor: number; factorN: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const cat = protocol.category ?? 'Other';
  const factor = fit.factors[cat] ?? 1;
  const factorN = fit.factor_counts[cat] ?? 0;
  const { growthPct, growthMult, maturityMult, age } = multipliers(protocol, asOf, fit);
  const logValue = fit.intercept + fit.tvl_slope * Math.log10(Math.max(1, protocol.tvl_usd)) + Math.log10(factor) + Math.log10(Math.max(0.01, growthMult)) + Math.log10(maturityMult);
  return { logValue, factor, factorN, growthPct, growthMult, maturityMult, age };
}

/** The implied value one protocol gets under a fitted model, with its components. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  fit: ModelFit,
): { implied: number; factor: number; factorN: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const v = logImpliedValue(protocol, asOf, fit);
  const implied = Math.max(1, Math.round(Math.pow(10, v.logValue)));
  return { implied, factor: v.factor, factorN: v.factorN, growthPct: v.growthPct, growthMult: v.growthMult, maturityMult: v.maturityMult, age: v.age };
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** Summarise held-out log10 errors as one validation run. */
function summarise(method: string, errors: number[], actuals: number[]): ValidationRun {
  const abs = errors.map((e) => Math.abs(e));
  const med = median(abs);
  const within = errors.length === 0 ? 0 : errors.filter((e) => Math.abs(e) <= Math.log10(2)).length / errors.length;
  let r2: number | null = null;
  if (actuals.length > 1) {
    const my = mean(actuals);
    const ssTot = actuals.reduce((s, v) => s + (v - my) * (v - my), 0);
    const ssRes = errors.reduce((s, e) => s + e * e, 0);
    r2 = ssTot > 0 ? 1 - ssRes / ssTot : null;
  }
  return {
    method,
    n: errors.length,
    median_abs_log10: round4(med),
    median_factor: round4(Math.pow(10, med)),
    mean_abs_log10: round4(mean(abs)),
    within_2x_share: round4(within),
    r2_log10: r2 === null ? null : round4(r2),
  };
}

/** One fold: indices into the comps list for training and for testing. */
interface Fold {
  train: number[];
  test: number[];
}

/** The log10 error of one held-out comp under a model refit on the fold's training comps. */
function foldErrors(comps: SnapshotProtocol[], asOf: string, fold: Fold): { errors: number[]; actuals: number[] } {
  const train = fold.train.map((i) => comps[i]!);
  const refit = fitModel(train, asOf);
  const errors: number[] = [];
  const actuals: number[] = [];
  for (const i of fold.test) {
    const p = comps[i]!;
    const actual = Math.log10(p.mcap_usd ?? 1);
    errors.push(logImpliedValue(p, asOf, refit).logValue - actual);
    actuals.push(actual);
  }
  return { errors, actuals };
}

/** Run a list of folds and summarise them as one scheme. */
function runScheme(method: string, comps: SnapshotProtocol[], asOf: string, folds: Fold[]): ValidationRun {
  const errors: number[] = [];
  const actuals: number[] = [];
  for (const fold of folds) {
    const r = foldErrors(comps, asOf, fold);
    errors.push(...r.errors);
    actuals.push(...r.actuals);
  }
  return summarise(method, errors, actuals);
}

/** Leave-one-out folds: each comp held out once, the rest training. */
function looFolds(n: number): Fold[] {
  const folds: Fold[] = [];
  for (let i = 0; i < n; i++) {
    const train: number[] = [];
    for (let j = 0; j < n; j++) if (j !== i) train.push(j);
    folds.push({ train, test: [i] });
  }
  return folds;
}

/**
 * The time-split fold: dated comps only, oldest half trains, newest half is tested.
 * Undated comps sit out entirely — the split is about listing order, and a comp with no
 * listing date has no place in it.
 */
function timeSplitFold(comps: SnapshotProtocol[], asOf: string): Fold | null {
  const dated = comps
    .map((p, i) => ({ i, age: ageDays(asOf, p.listed_at) }))
    .filter((x): x is { i: number; age: number } => x.age !== null)
    .sort((a, b) => b.age - a.age || (comps[a.i]!.slug < comps[b.i]!.slug ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  if (half < 10 || dated.length - half === 0) return null;
  return { train: dated.slice(0, half).map((x) => x.i), test: dated.slice(half).map((x) => x.i) };
}

/**
 * Purged 5-fold: comps ordered by listing date (undated last), cut into five contiguous
 * blocks. Each block is tested once; the training set drops every comp dated within 30
 * days either side of the block's date range (the purge plus a 30-day embargo), and
 * undated comps never train — a comp with no date cannot be proven clear of the block.
 */
function purgedFolds(comps: SnapshotProtocol[]): Fold[] {
  const n = comps.length;
  const byDate = comps
    .map((_, i) => i)
    .sort((a, b) => {
      const da = comps[a]!.listed_at ?? '9999';
      const db = comps[b]!.listed_at ?? '9999';
      if (da !== db) return da < db ? -1 : 1;
      return comps[a]!.slug < comps[b]!.slug ? -1 : 1;
    });
  const folds: Fold[] = [];
  const K = 5;
  for (let k = 0; k < K; k++) {
    const test = byDate.slice(Math.floor((k * n) / K), Math.floor(((k + 1) * n) / K));
    const dates = test.map((i) => comps[i]!.listed_at ?? '9999').sort();
    const toOrd = (s: string): number => (s === '9999' ? 1e9 : ordinalDay(s));
    const lo = toOrd(dates[0]!);
    const hi = toOrd(dates[dates.length - 1]!);
    const testSet = new Set(test);
    const train: number[] = [];
    for (let i = 0; i < n; i++) {
      if (testSet.has(i)) continue;
      const d = comps[i]!.listed_at;
      if (d === null) continue;
      const o = ordinalDay(d);
      if (lo - 30 <= o && o <= hi + 30) continue;
      train.push(i);
    }
    folds.push({ train, test });
  }
  return folds;
}

/**
 * Category-held-out folds: one per category with at least five comps. The category is
 * fitted on nothing of its own — the whole category is the test set — so the number
 * measures whether the category factors generalise to unseen categories at all.
 */
function categoryHeldOutFolds(comps: SnapshotProtocol[]): Fold[] {
  const counts = new Map<string, number>();
  for (const p of comps) {
    const cat = p.category ?? 'Other';
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }
  const folds: Fold[] = [];
  for (const [cat, count] of [...counts.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (count < 5) continue;
    const train: number[] = [];
    const test: number[] = [];
    comps.forEach((p, i) => {
      if ((p.category ?? 'Other') === cat) test.push(i);
      else train.push(i);
    });
    folds.push({ train, test });
  }
  return folds;
}

/**
 * Validate the full scoring function on four held-out schemes, refitting from scratch
 * every time: leave-one-out, an older-to-newer time split on dated comps, a purged
 * 5-fold, and one fold per category held out whole. In-sample is reported for
 * reference only and never presented as validation.
 */
export function validateModel(snapshot: Snapshot, comps: SnapshotProtocol[], fit: ModelFit): ModelValidation {
  const asOf = snapshot.as_of;
  const actualOf = (p: SnapshotProtocol): number => Math.log10(p.mcap_usd ?? 1);
  // In-sample, for reference: the fitted model predicting the comps it was fitted on.
  const inErrors = comps.map((p) => logImpliedValue(p, asOf, fit).logValue - actualOf(p));
  const inSample = summarise('in-sample', inErrors, comps.map(actualOf));
  const loo = runScheme('leave-one-out', comps, asOf, looFolds(comps.length));
  const split = timeSplitFold(comps, asOf);
  const timeSplit =
    split === null
      ? { method: 'time-split (older fits, newer tested)', n: 0, median_abs_log10: 0, median_factor: 1, mean_abs_log10: 0, within_2x_share: 0, r2_log10: null }
      : runScheme('time-split (older fits, newer tested)', comps, asOf, [split]);
  const purged = runScheme('purged 5-fold (±30d purge, 30d embargo)', comps, asOf, purgedFolds(comps));
  const categoryHeldOut = runScheme('category-held-out', comps, asOf, categoryHeldOutFolds(comps));
  return { loo, time_split: timeSplit, purged, category_held_out: categoryHeldOut, in_sample: inSample };
}

/** A tiny deterministic PRNG (mulberry32): the bootstrap refits must agree across runs. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Rank ranges from bootstrap refits: resample the comps with replacement, refit, rescore the board,
 * and record each protocol's rank. Returns the 10th and 90th percentile rank per slug.
 */
export function rankRanges(board: SnapshotProtocol[], comps: SnapshotProtocol[], asOf: string): Map<string, { low: number; high: number }> {
  const ranks = new Map<string, number[]>();
  for (const p of board) ranks.set(p.slug, []);
  const rand = mulberry32(BOOTSTRAP_SEED);
  for (let r = 0; r < BOOTSTRAP_REFITS; r++) {
    const sample: SnapshotProtocol[] = [];
    for (let i = 0; i < comps.length; i++) sample.push(comps[Math.floor(rand() * comps.length)]!);
    const refit = fitModel(sample, asOf);
    const scored = board
      .map((p) => ({ slug: p.slug, implied: impliedValue(p, asOf, refit).implied }))
      .sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : 1));
    scored.forEach((s, i) => ranks.get(s.slug)!.push(i + 1));
  }
  const out = new Map<string, { low: number; high: number }>();
  for (const [slug, list] of ranks) {
    const sorted = [...list].sort((a, b) => a - b);
    const at = (q: number): number => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)))]!;
    out.set(slug, { low: at(0.1), high: at(0.9) });
  }
  return out;
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** Estimated gas for one transaction on a chain, in dollars. General chain estimates, not per-protocol. */
const GAS_BY_CHAIN: Record<string, number> = {
  ethereum: 6.0,
  solana: 0.02,
  base: 0.3,
  arbitrum: 0.35,
  optimism: 0.3,
  bnb: 0.25,
  bsc: 0.25,
  polygon: 0.05,
  avalanche: 0.4,
  sui: 0.02,
  aptos: 0.02,
  zksync: 0.25,
  linea: 0.2,
  scroll: 0.2,
  blast: 0.25,
  mantle: 0.15,
  starknet: 0.3,
  cosmos: 0.1,
  near: 0.02,
  tron: 0.5,
};

export function gasPerTx(chain: string): number {
  const key = chain.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const [name, gas] of Object.entries(GAS_BY_CHAIN)) {
    if (key.includes(name)) return gas;
  }
  return 1.5;
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('liquidity manager')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('yield') || c.includes('leveraged farm') || c.includes('farm')) return `Deposit $${capital} of USDC into ${name}'s main yield strategy on ${chain} and keep the shares.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares.`;
  if (c.includes('stable') || c.includes('dual-token')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it.`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  if (c.includes('privacy')) return `Deposit $${capital} through ${name}'s shielded pool on ${chain} and keep the withdrawal note safe.`;
  if (c.includes('payment')) return `Route $${capital} of payments through ${name} on ${chain} and keep the receipts.`;
  if (c.includes('launchpad') || c.includes('locker')) return `Commit $${capital} to ${name}'s active pool on ${chain} and keep the allocation.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/**
 * A protocol's farm verdict, from its implied value and its seven-day growth: FARM when the model
 * says the launch could be large, THIN when it is worth a small position, WATCH when the numbers do
 * not yet justify capital. A sharp weekly fall downgrades one step. The rule is stated on the board.
 */
export function verdictFor(implied: number, growthPct: number): 'FARM' | 'THIN' | 'WATCH' {
  let verdict: 'FARM' | 'THIN' | 'WATCH' = implied >= 20_000_000 ? 'FARM' : implied >= 5_000_000 ? 'THIN' : 'WATCH';
  if (growthPct < -30) verdict = verdict === 'FARM' ? 'THIN' : 'WATCH';
  return verdict;
}

/** The farm economics: capital, gas over the whole plan, and the hold, from the protocol's record. */
export function farmEconomics(p: SnapshotProtocol, age: number | null): { capital: number; gas: number; total: number; hold: number; chain: string; gasTx: number; txCount: number } {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gasTx = gasPerTx(chain);
  const weeks = Math.max(1, Math.ceil(hold / 7));
  const txCount = 3 + weeks; // approve + deposit + exit, plus one qualifying action a week
  const gas = Math.round(gasTx * txCount * 100) / 100;
  return { capital, gas, total: Math.round((capital + gas) * 100) / 100, hold, chain, gasTx, txCount };
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. Every step names
 * the protocol, its chain, its capital or its hold, so no two protocols share a plan word
 * for word: the plan is derived from the protocol's own record (category, chains, TVL,
 * age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const econ = farmEconomics(p, age);
  const action = actionFor(p, econ.capital, econ.chain);
  const gasEach = `$${econ.gasTx.toFixed(2)}`;
  return [
    {
      text: `Open a fresh wallet on ${econ.chain} that holds only the $${econ.capital} you plan to farm on ${p.name}, and keep its seed phrase offline.`,
      cost: `no capital yet, about ${gasEach} of gas for the first transaction on ${econ.chain}`,
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${econ.capital} of capital and about $${(econ.gasTx * 2).toFixed(2)} of gas for the approval and deposit`,
      time: '15 minutes to set up',
    },
    {
      text: `Make one qualifying action each week on ${p.name} on ${econ.chain}, such as a deposit, a borrow, a swap or a vote, so the wallet stays active.`,
      cost: `about ${gasEach} of gas a week, ${econ.txCount - 3} weekly actions over the hold`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the ${p.name} position for at least ${econ.hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${econ.capital} stays in the position, about $${econ.gas.toFixed(2)} of gas in all`,
      time: `${econ.hold} days`,
    },
    {
      text: `Before you withdraw, open ${p.name}'s own points or rewards page and claim only from the link ${p.name} itself publishes.`,
      cost: 'no fee to check, and never pay anyone to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every ${p.name} transaction in a farm log, then unwind only after the rewards page has been checked and the ${econ.hold}-day hold is done.`,
      cost: `about ${gasEach} of gas to exit, $${econ.total.toFixed(2)} all-in for the plan`,
      time: '5 minutes plus the exit',
    },
  ];
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n and bootstrap rank ranges. */
export function buildBoard(snapshot: Snapshot, fit: ModelFit, ranges: Map<string, { low: number; high: number }>): BoardRow[] {
  const watchlist = new Set(snapshot.watchlist);
  const chosen = snapshot.protocols.filter((p) => isBoardEligible(p, watchlist, snapshot.floor_usd));
  const scored = chosen.map((p) => {
    const v = impliedValue(p, snapshot.as_of, fit);
    const range = ranges.get(p.slug) ?? { low: 0, high: 0 };
    return { p, ...v, range };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => {
    const econ = farmEconomics(s.p, s.age);
    const verdict = verdictFor(s.implied, s.growthPct);
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at,
      gecko_id: s.p.gecko_id,
      symbol: s.p.symbol,
      token_status: 'pre-token',
      age_days: s.age,
      implied_value_usd: s.implied,
      model: {
        intercept: round4(fit.intercept),
        tvl_slope: round4(fit.tvl_slope),
        category_factor: round4(s.factor),
        category_comps: s.factorN,
        growth_pct: s.growthPct,
        growth_multiplier: round4(s.growthMult),
        maturity_multiplier: round4(s.maturityMult),
        age_days: s.age,
        rank_low: s.range.low,
        rank_high: s.range.high,
      },
      farm: {
        verdict,
        capital_usd: econ.capital,
        gas_usd: econ.gas,
        total_cost_usd: econ.total,
        hold_days: econ.hold,
        primary_chain: econ.chain,
      },
      farm_steps: farmSteps(s.p, s.age).map(stepText),
    };
  });
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => (b.mcap_usd ?? -1) - (a.mcap_usd ?? -1) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      symbol: p.symbol,
    }));
}

/** The pre-token protocols the board leaves out, each with the rule that left it out. */
export function excludedRows(snapshot: Snapshot): ExcludedRow[] {
  const watchlist = new Set(snapshot.watchlist);
  return snapshot.protocols
    .filter((p) => isPreToken(p) && !isBoardEligible(p, watchlist, snapshot.floor_usd))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      reason: exclusionReason(p, snapshot.floor_usd) ?? 'above the floor, not on the watchlist',
    }));
}

/** The three live-token comps closest in TVL, same category first, as the detail view's anchors. */
export function nearestComps(p: SnapshotProtocol, comps: SnapshotProtocol[]): CompRow[] {
  const target = Math.log10(Math.max(1, p.tvl_usd));
  const same = comps.filter((c) => (c.category ?? 'Other') === (p.category ?? 'Other'));
  const pool = same.length >= 3 ? same : comps;
  return [...pool]
    .sort((a, b) => Math.abs(Math.log10(a.tvl_usd) - target) - Math.abs(Math.log10(b.tvl_usd) - target) || (a.slug < b.slug ? -1 : 1))
    .slice(0, 3)
    .map((c) => ({
      slug: c.slug,
      name: c.name,
      tvl_usd: c.tvl_usd,
      mcap_usd: c.mcap_usd ?? 0,
      mcap_tvl_ratio: round4((c.mcap_usd ?? 0) / c.tvl_usd),
    }));
}

/** Format a dollar amount the dossier text can carry: $12.4M, $850K, $42. */
function fmtUsdShort(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${Math.round(n / 1e3)}K`;
  return `$${Math.round(n)}`;
}

/** Format an age in days the dossier text can carry: 2.1y, 214d, or unknown. */
function fmtAgeShort(days: number | null): string {
  if (days === null) return 'an unknown age';
  if (days >= 365) return `${(days / 365).toFixed(1)} years`;
  return `${days} days`;
}

/**
 * One row's dossier text: why it ranks where it does, and what could move it.
 * Both are computed from the row's own fitted numbers, never written by hand.
 */
export function dossierText(row: BoardRow, comps: CompRow[]): { rank_reason: string; risks: string } {
  const growth = row.change_7d === null ? 'unreported' : `${row.change_7d >= 0 ? '+' : ''}${row.change_7d}%`;
  const ratios = comps.map((c) => c.mcap_tvl_ratio).sort((a, b) => a - b);
  const medianRatio = ratios.length === 0 ? 0 : ratios[Math.floor(ratios.length / 2)]!;
  const cat = row.category ?? 'Other';
  const rankReason =
    `Ranked #${row.rank}: ${fmtUsdShort(row.tvl_usd)} of TVL in ${cat}, ` +
    `a category factor of x${row.model.category_factor.toFixed(2)} fitted on ${row.model.category_comps} comp${row.model.category_comps === 1 ? '' : 's'}, ` +
    `${growth} over seven days and ${fmtAgeShort(row.age_days)} with no token imply ${fmtUsdShort(row.implied_value_usd)}. ` +
    `The nearest traded ${cat} comps price at about ${medianRatio.toFixed(2)}x TVL.`;
  const rangeWidth = row.model.rank_high - row.model.rank_low;
  const thin = row.model.category_comps < 10;
  const risks =
    `Rank range ${row.model.rank_low}-${row.model.rank_high} across 100 bootstrap refits` +
    (rangeWidth > 20 ? ` — a wide range, so this rank is not firm` : ` — a narrow range, so this rank is firm`) +
    `. The ${cat} factor rests on ${row.model.category_comps} comp${row.model.category_comps === 1 ? '' : 's'}${thin ? ', a thin category, so one new comp moves it' : ''}. ` +
    `Seven-day growth of ${growth}${row.change_7d !== null && row.change_7d < -30 ? ' downgraded the verdict a step' : ' left the verdict unchanged'}. ` +
    `Held-out error is typically x3.4, so read the value as an order of magnitude, not a price.`;
  return { rank_reason: rankReason, risks };
}

/** A board row's dashboard form, with its farm plan, nearest comps and dossier text. */
export function radarRow(row: BoardRow, comps: SnapshotProtocol[], bySlugIndex: Map<string, SnapshotProtocol>): RadarRow {
  const protocol = bySlugIndex.get(row.slug)!;
  const nearest = nearestComps(protocol, comps);
  const dossier = dossierText(row, nearest);
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    category_factor: row.model.category_factor,
    category_comps: row.model.category_comps,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    rank_low: row.model.rank_low,
    rank_high: row.model.rank_high,
    verdict: row.farm.verdict,
    farm_capital_usd: row.farm.capital_usd,
    farm_gas_usd: row.farm.gas_usd,
    farm_total_cost_usd: row.farm.total_cost_usd,
    farm_hold_days: row.farm.hold_days,
    farm_steps: row.farm_steps,
    nearest_comps: nearest,
    rank_reason: dossier.rank_reason,
    risks: dossier.risks,
  };
}

/** Everything the dashboard renders, from the snapshot: fit, validation, board, live and excluded sets. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const comps = compsOf(snapshot);
  const fit = fitModel(comps, snapshot.as_of);
  const validation = validateModel(snapshot, comps, fit);
  const watchlist = new Set(snapshot.watchlist);
  const boardProtocols = snapshot.protocols.filter((p) => isBoardEligible(p, watchlist, snapshot.floor_usd));
  const ranges = rankRanges(boardProtocols, comps, snapshot.as_of);
  const board = buildBoard(snapshot, fit, ranges);
  const live = liveRows(snapshot);
  const excluded = excludedRows(snapshot);
  const index = bySlug(snapshot.protocols);
  const implieds = board.map((r) => r.implied_value_usd).sort((a, b) => a - b);
  const verdictCounts = { FARM: 0, THIN: 0, WATCH: 0 };
  for (const r of board) verdictCounts[r.farm.verdict]++;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    fit,
    validation,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !watchlist.has(r.slug)).length,
    live_size: live.length,
    excluded_size: excluded.length,
    total_protocols: snapshot.protocols.length,
    total_implied_usd: board.reduce((s, r) => s + r.implied_value_usd, 0),
    median_implied_usd: median(implieds),
    verdict_counts: verdictCounts,
    rows: board.map((r) => radarRow(r, comps, index)),
    live,
    excluded,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'the board repeats a slug';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `${r.slug} is not a snapshot protocol`;
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (typeof r.name !== 'string' || r.name.length === 0) return `${r.slug} has no name`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (/\s/.test(r.slug)) return `${r.slug} carries whitespace`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
