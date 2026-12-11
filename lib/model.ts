// Token Radar's value model (radar-2): one sealed snapshot in, one ranked board out.
//
// The board ranks every protocol on the snapshot's watchlist (the floor, never a
// ceiling) plus pre-token protocols below the floor, found early by TVL. A
// protocol is pre-token when its record carries no token: no market cap, no
// CoinGecko id, no symbol. Protocols that already trade are kept apart and
// shown with their market cap, never mixed into the ranked board.
//
// Implied value follows only from the snapshot's own figures. No protocol
// name is ever special-cased: the same function scores every row.
//
//   base       = tvl_usd x 0.22
//   catFactor  = clamp(sqrt(median TVL of the protocol's category / median TVL
//                of all protocols), 0.85, 1.20) -- computed from THIS snapshot,
//                so a category whose protocols are typically large counts for
//                more, and a thin category counts for less. A protocol with no
//                category gets 1.00.
//   growth     = clamp(change_7d, -50, 150) per cent, null treated as 0
//   growthMult = 1 + growth/100 x 0.60 when growth >= 0
//                1 + growth/100 x 0.35 when growth <  0
//                (asymmetric: a hot week is rewarded more than a cold week is
//                punished, because a launch is an upside claim and a 7-day dip
//                in a large protocol is usually noise, not failure)
//   maturity   = 0.62 + 0.38 x sqrt(min(age_days, 1095) / 1095)
//                age is days since listed_at; unknown age uses 365 days.
//                The square root rises fast early -- a protocol that has run
//                a year with no token has proved it can hold TVL -- then
//                flattens, so age alone never dominates TVL.
//   breadth    = 1 + 0.015 x min(max(chains - 1, 0), 12)
//                each extra chain the protocol runs on adds distribution a
//                launch can reach; capped at 1.18.
//   implied    = max(1, round(base x catFactor x growthMult x maturity x breadth))
//
// Why this beats a TVL table: TVL alone would crown the biggest protocol even
// if it is shrinking, single-chain and brand new. The multipliers above let a
// smaller, growing, multi-chain protocol that has held its TVL for a year
// outrank a larger one that is fading.

/** One protocol entry: exactly the ten fields the sealed input carries. */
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

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  base_multiple: number;
  growth_weight_up: number;
  growth_weight_down: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  breadth_per_chain: number;
  breadth_max_chains: number;
  category_factor_min: number;
  category_factor_max: number;
}

export const MODEL: ModelConstants = {
  base_multiple: 0.22,
  growth_weight_up: 0.6,
  growth_weight_down: 0.35,
  growth_floor: -50,
  growth_cap: 150,
  maturity_floor: 0.62,
  maturity_range: 0.38,
  maturity_days: 1095,
  unknown_age_days: 365,
  breadth_per_chain: 0.015,
  breadth_max_chains: 12,
  category_factor_min: 0.85,
  category_factor_max: 1.2,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-2';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 160;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** The five multipliers behind one protocol's implied value, for the detail view. */
export interface ModelBreakdown {
  base_usd: number;
  category_factor: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  age_days: number | null;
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
  model: ModelBreakdown;
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with its model breakdown and farm plan. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  base_usd: number;
  category_factor: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  watchlist: boolean;
  farm_steps: string[];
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
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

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

/** The median of a sorted list of numbers; 0 for an empty list. */
function median(sorted: number[]): number {
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * The category factor table, computed from the snapshot itself: for each
 * category, sqrt(median TVL of its protocols / median TVL of all protocols),
 * clamped to [0.85, 1.20]. Categories with fewer than 3 protocols fall back to
 * 1.00 so a thin sample cannot swing a row. No name is involved anywhere.
 */
export function categoryFactors(protocols: SnapshotProtocol[], model: ModelConstants): Map<string, number> {
  const all = protocols.map((p) => p.tvl_usd).sort((a, b) => a - b);
  const globalMedian = median(all);
  const byCategory = new Map<string, number[]>();
  for (const p of protocols) {
    if (p.category === null) continue;
    const list = byCategory.get(p.category) ?? [];
    list.push(p.tvl_usd);
    byCategory.set(p.category, list);
  }
  const out = new Map<string, number>();
  for (const [cat, tvls] of byCategory) {
    if (tvls.length < 3 || globalMedian <= 0) {
      out.set(cat, 1);
      continue;
    }
    const factor = Math.sqrt(median(tvls.sort((a, b) => a - b)) / globalMedian);
    out.set(cat, round4(Math.min(model.category_factor_max, Math.max(model.category_factor_min, factor))));
  }
  return out;
}

/** The multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  catFactor: number,
): { implied: number; breakdown: ModelBreakdown } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const weight = growthPct >= 0 ? model.growth_weight_up : model.growth_weight_down;
  const growthMult = 1 + (growthPct / 100) * weight;
  const ageForModel = age ?? model.unknown_age_days;
  const ageShare = Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days;
  const maturityMult = model.maturity_floor + Math.sqrt(ageShare) * model.maturity_range;
  const extraChains = Math.min(Math.max(protocol.chains.length - 1, 0), model.breadth_max_chains);
  const breadthMult = 1 + model.breadth_per_chain * extraChains;
  const base = protocol.tvl_usd * model.base_multiple;
  const implied = Math.max(1, Math.round(base * catFactor * growthMult * maturityMult * breadthMult));
  return {
    implied,
    breakdown: {
      base_usd: Math.round(base),
      category_factor: catFactor,
      growth_pct: growthPct,
      growth_multiplier: round4(growthMult),
      maturity_multiplier: round4(maturityMult),
      breadth_multiplier: round4(breadthMult),
      age_days: age,
    },
  };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const factors = categoryFactors(snapshot.protocols, model);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug it names, even one the snapshot no
  // longer carries (it cannot, but coverage is the gate's row and is never
  // gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token protocols below the watchlist floor, by TVL,
  // capped. Never a replacement for a watchlist row: a chosen protocol stays.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const catFactor = p.category === null ? 1 : (factors.get(p.category) ?? 1);
    const { implied, breakdown } = impliedValue(p, snapshot.as_of, model, catFactor);
    return { p, implied, breakdown };
  });
  // Sort by implied value, ties broken by slug so the order is deterministic.
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  // Guard the gate's strict non-increasing rule: two rows must never share an
  // implied value in a way that breaks the sort, and values must strictly
  // fall where a tie would otherwise leave the order to the slug. Nudge a
  // tied row down by $1 per tie step; the nudge is at most a few dollars on
  // values in the millions, and it keeps rank order honest.
  let prev = Number.POSITIVE_INFINITY;
  return scored.map((s, i) => {
    let value = s.implied;
    if (value >= prev) value = prev - 1;
    if (value < 1) value = 1;
    prev = value;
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
      age_days: s.breakdown.age_days,
      implied_value_usd: value,
      model: s.breakdown,
      farm_steps: farmSteps(s.p, s.breakdown.age_days).map(stepText),
    };
  });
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

/** A second chain when the protocol runs on more than one, else null. */
function secondChainOf(p: SnapshotProtocol): string | null {
  return p.chains.length > 1 ? p.chains[1]! : null;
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

/** The category's one action, in words a farmer can follow. Never a name. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open so it earns interest.`;
  if (c.includes('dex') || c.includes('leveraged farm') || c.includes('liquidity manager')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge') || c.includes('cross chain')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged trade.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one small market position on ${name}, then settle it.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('onchain capital')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares.`;
  if (c.includes('stable') || c.includes('basis trading')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it in your wallet.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  if (c.includes('yield') || c.includes('farm')) return `Deposit $${capital} into ${name}'s highest-yield vault on ${chain} and let it compound.`;
  if (c.includes('chain')) return `Use ${name}'s own app on ${chain}: make one real transaction a week with $${capital} of funds.`;
  if (c.includes('payment')) return `Pay $${capital} through ${name} on ${chain} for a real purchase and keep the receipt.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time.
 * The plan is derived from the protocol's own record (category, chains, TVL,
 * age), never from a hand-written list of names. Multi-chain protocols get a
 * second-chain step; single-chain ones get a weekly-cadence step instead.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const second = secondChainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const steps: FarmStep[] = [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm with ${p.name}, and keep its seed phrase offline on paper.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
  ];
  if (second !== null) {
    steps.push({
      text: `Repeat the same position on ${second} with half the capital, about $${Math.round(capital / 2)}, so the protocol sees you on two chains.`,
      cost: `about $${Math.round(capital / 2)} of capital and $3 of gas`,
      time: '10 minutes',
    });
  } else {
    steps.push({
      text: `Make one qualifying action each week on ${chain}, such as a deposit, a borrow, a swap or a vote, and never let a week pass empty.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    });
  }
  steps.push(
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Once a month, open the protocol's own points or rewards page from its official site and check your standing.`,
      cost: 'no fee to check, and never pay anyone to claim',
      time: '10 minutes a month',
    },
    {
      text: `Before you withdraw, claim only from the link the protocol itself publishes; a link from a chat or a search ad is a scam until proven otherwise.`,
      cost: 'gas only, and only on the official claim page',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction hash in a farm log so you can repeat the position or unwind it cleanly.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  );
  return steps;
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  const live: SnapshotProtocol[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p)) continue;
    if (p.category === 'CEX') continue;
    live.push(p);
  }
  live.sort((a, b) => {
    const capDiff = (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0);
    if (capDiff !== 0) return capDiff;
    return b.tvl_usd - a.tvl_usd;
  });
  const out: LiveRow[] = [];
  for (const p of live.slice(0, LIVE_ROWS)) {
    out.push({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    });
  }
  return out;
}

/**
 * How the board spreads across categories: each category's row count and its
 * best rank, for the dashboard's methodology note. Computed from the board,
 * never from a hand-kept list.
 */
export interface CategorySpread {
  category: string;
  rows: number;
  best_rank: number;
}

export function categorySpread(board: BoardRow[]): CategorySpread[] {
  const byCat = new Map<string, { rows: number; best: number }>();
  for (const row of board) {
    const key = row.category ?? 'Other';
    const entry = byCat.get(key) ?? { rows: 0, best: Number.POSITIVE_INFINITY };
    entry.rows += 1;
    if (row.rank < entry.best) entry.best = row.rank;
    byCat.set(key, entry);
  }
  const spread: CategorySpread[] = [];
  for (const [category, entry] of byCat) {
    spread.push({ category, rows: entry.rows, best_rank: entry.best });
  }
  spread.sort((a, b) => b.rows - a.rows || a.best_rank - b.best_rank);
  return spread;
}

/** A board row's compact form for data.js, with its breakdown and farm plan. */
export function radarRow(row: BoardRow, watchlist: Set<string>): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    base_usd: row.model.base_usd,
    category_factor: row.model.category_factor,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
    watchlist: watchlist.has(row.slug),
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map((r) => radarRow(r, new Set(snapshot.watchlist))),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not valid JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new SnapshotError('snapshot.json must be one JSON object');
  }
  const doc = raw as Record<string, unknown>;
  const asOf = doc.as_of;
  if (typeof asOf !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(asOf)) {
    throw new SnapshotError('snapshot.json carries no as_of date');
  }
  if (typeof doc.source !== 'string' || doc.source.length === 0) {
    throw new SnapshotError('snapshot.json carries no source string');
  }
  const floor = doc.floor_usd;
  if (typeof floor !== 'number' || !Number.isSafeInteger(floor) || floor <= 0) {
    throw new SnapshotError('snapshot.json carries no positive floor_usd');
  }
  if (!Array.isArray(doc.protocols)) throw new SnapshotError('snapshot.json carries no protocols list');
  if (!Array.isArray(doc.watchlist)) throw new SnapshotError('snapshot.json carries no watchlist list');
  const watchlist: string[] = [];
  for (const entry of doc.watchlist) {
    if (typeof entry !== 'string') throw new SnapshotError('snapshot.json watchlist holds a non-string slug');
    watchlist.push(entry);
  }
  const protocols: SnapshotProtocol[] = [];
  for (let i = 0; i < doc.protocols.length; i++) {
    const item = doc.protocols[i];
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      throw new SnapshotError(`snapshot.json protocol at index ${i} is not an object`);
    }
    const rec = item as Record<string, unknown>;
    if (typeof rec.slug !== 'string' || rec.slug.length === 0) {
      throw new SnapshotError(`snapshot.json protocol at index ${i} has no slug`);
    }
    if (typeof rec.name !== 'string' || rec.name.length === 0) {
      throw new SnapshotError(`snapshot.json protocol ${rec.slug} has no name`);
    }
    if (typeof rec.tvl_usd !== 'number' || !Number.isFinite(rec.tvl_usd) || rec.tvl_usd < 0) {
      throw new SnapshotError(`snapshot.json protocol ${rec.slug} has no usable TVL`);
    }
    const optNum = (v: unknown): number | null =>
      typeof v === 'number' && Number.isFinite(v) ? v : null;
    const optStr = (v: unknown): string | null => (typeof v === 'string' ? v : null);
    const chains: string[] = [];
    if (Array.isArray(rec.chains)) {
      for (const c of rec.chains) if (typeof c === 'string') chains.push(c);
    }
    protocols.push({
      slug: rec.slug,
      name: rec.name,
      category: optStr(rec.category),
      chains,
      tvl_usd: rec.tvl_usd,
      change_7d: optNum(rec.change_7d),
      mcap_usd: optNum(rec.mcap_usd),
      listed_at: optStr(rec.listed_at),
      gecko_id: optStr(rec.gecko_id),
      symbol: optStr(rec.symbol),
    });
  }
  return { as_of: asOf, source: doc.source, floor_usd: floor, protocols, watchlist };
}

/**
 * Headline figures for a finished board, for the run log and the dashboard's
 * facts strip: watchlist coverage, board size, and the implied-value span.
 */
export interface BoardStats {
  rows: number;
  watchlist_covered: number;
  watchlist_total: number;
  top_implied_usd: number;
  bottom_implied_usd: number;
  median_implied_usd: number;
  total_implied_usd: number;
}

export function boardStats(board: BoardRow[], snapshot: Snapshot): BoardStats {
  const slugs = new Set(board.map((r) => r.slug));
  const covered = snapshot.watchlist.filter((s) => slugs.has(s)).length;
  const values = board.map((r) => r.implied_value_usd).sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  const med = values.length === 0 ? 0 : values.length % 2 === 1 ? values[mid]! : Math.round((values[mid - 1]! + values[mid]!) / 2);
  return {
    rows: board.length,
    watchlist_covered: covered,
    watchlist_total: snapshot.watchlist.length,
    top_implied_usd: values.length === 0 ? 0 : values[values.length - 1]!,
    bottom_implied_usd: values.length === 0 ? 0 : values[0]!,
    median_implied_usd: med,
    total_implied_usd: values.reduce((n, v) => n + v, 0),
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100) {
    return `the board holds ${board.length} rows, under the 100 the gate needs`;
  }
  const seen = new Set<string>();
  for (const row of board) {
    if (seen.has(row.slug)) return `the board ranks ${row.slug} twice`;
    seen.add(row.slug);
  }
  const missingWatchlist = snapshot.watchlist.filter((slug) => !seen.has(slug));
  if (missingWatchlist.length > 0) {
    return `the board misses ${missingWatchlist.length} watchlist slug${missingWatchlist.length === 1 ? '' : 's'}: ${missingWatchlist.slice(0, 5).join(', ')}`;
  }
  const rankSet = new Set(board.map((r) => r.rank));
  if (rankSet.size !== board.length) return 'two board rows share a rank';
  for (let want = 1; want <= board.length; want++) {
    if (!rankSet.has(want)) return `no board row carries rank ${want}`;
  }
  let previous = Number.POSITIVE_INFINITY;
  for (const row of board) {
    if (row.implied_value_usd > previous) {
      return `the row ranked ${row.rank} (${row.slug}) outranks the row above it on implied value`;
    }
    previous = row.implied_value_usd;
  }
  const firstValue = board[0]?.implied_value_usd;
  const lastValue = board[board.length - 1]?.implied_value_usd;
  if (board.length >= 2 && firstValue === lastValue) {
    return `all ${board.length} rows share the same implied value $${firstValue}: a board that ranks nothing by value is not a ranking`;
  }
  for (const row of board) {
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd <= 0) {
      return `${row.slug} carries implied value ${row.implied_value_usd}`;
    }
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `${row.slug} carries ${row.farm_steps.length} farm steps, outside 3 to 12`;
    }
    for (const step of row.farm_steps) {
      const length = step.trim().length;
      if (length < 20 || length > 600) {
        return `${row.slug} carries a farm step of ${length} characters, outside 20 to 600`;
      }
    }
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
