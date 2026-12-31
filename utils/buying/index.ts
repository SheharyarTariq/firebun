import { shiftIsoDate, type BaseUnit } from "@/utils/helper";

/**
 * The rules behind "is this right?" and "what should I buy?", as plain functions: the forms
 * run them while someone types, the buying list and the platform's demand screen run them on
 * the server. No database and no clock in here — callers pass today's date.
 */

const DAY_MS = 86_400_000;

/** Whole days from one ISO date to another (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// ---------------------------------------------------------------------------
// Typing mistakes
// ---------------------------------------------------------------------------

/** A price this many times above or below the last one is worth a second look. */
export const PRICE_JUMP = 1.4;

/** Both prices per base unit. Free goods and a first purchase have nothing to compare. */
export function priceJump(unitCost: number | null, lastUnitCost: number | null | undefined): "higher" | "lower" | null {
  if (!unitCost || !lastUnitCost || unitCost <= 0 || lastUnitCost <= 0) return null;
  // The stored cost is rounded to 6 decimals; without the margin exactly 1.4x flickers.
  if (unitCost / lastUnitCost >= PRICE_JUMP - 1e-9) return "higher";
  if (lastUnitCost / unitCost >= PRICE_JUMP - 1e-9) return "lower";
  return null;
}

/** More than this in one serving is nearly always kg typed for g, or a pack count typed as weight. */
const MAX_SERVING: Record<BaseUnit, number> = { g: 1000, ml: 1000, pcs: 100 };
const MAX_SERVING_PACKS = 10;

/** True when a recipe line takes an unlikely amount for one serving (base units). */
export function unusualServing(item: { baseUnit: BaseUnit; packSize: number | null }, qtyBase: number): boolean {
  if (!(qtyBase > 0)) return false;
  if (qtyBase > MAX_SERVING[item.baseUnit]) return true;
  // A "pack" of one piece is just a piece, so counting packs would say nothing.
  return item.packSize !== null && item.packSize > 1 && qtyBase >= item.packSize * MAX_SERVING_PACKS;
}

// ---------------------------------------------------------------------------
// Buying rhythm — how often, and how much each time
// ---------------------------------------------------------------------------

export interface BuyDay {
  /** yyyy-mm-dd */
  date: string;
  /** Base units bought that day. */
  qty: number;
}

export interface BuyingRhythm {
  everyDays: number;
  /** Base units bought on a usual day of buying. */
  usualQty: number;
  lastDate: string;
  nextDate: string;
}

const MIN_BUY_DAYS = 3;
/** Habits change; only the most recent buys say what happens next. */
const RECENT_BUY_DAYS = 8;

/** Null until something was bought on three different days: two dates make a gap, not a habit. */
export function buyingRhythm(buys: BuyDay[]): BuyingRhythm | null {
  const byDate = new Map<string, number>();
  for (const b of buys) byDate.set(b.date, (byDate.get(b.date) ?? 0) + b.qty);
  const days = [...byDate.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).slice(-RECENT_BUY_DAYS);
  if (days.length < MIN_BUY_DAYS) return null;
  const gaps = days.slice(1).map(([date], i) => daysBetween(days[i][0], date));
  const everyDays = Math.max(1, Math.round(median(gaps)));
  const lastDate = days[days.length - 1][0];
  return {
    everyDays,
    usualQty: median(days.map(([, qty]) => qty)),
    lastDate,
    nextDate: shiftIsoDate(lastDate, everyDays),
  };
}

/** Not bought for this long (or three times its usual gap): the shop has stopped buying it. */
export function rhythmIsStale(rhythm: BuyingRhythm, today: string): boolean {
  return daysBetween(rhythm.lastDate, today) > Math.max(30, rhythm.everyDays * 3);
}

// ---------------------------------------------------------------------------
// What to buy
// ---------------------------------------------------------------------------

export interface PlanInput {
  baseUnit: BaseUnit;
  packSize: number | null;
  currentQty: number;
  lowStockThreshold: number | null;
  /** Average base units a day of trading uses; 0 when sales never deduct it. */
  usePerDay: number;
  /** Already used today; the rest of a usual day is still to come before "tomorrow". */
  usedToday: number;
  rhythm: BuyingRhythm | null;
}

export type PlanReason =
  | { kind: "usage"; perDay: number; daysLeft: number }
  | { kind: "rhythm"; everyDays: number; lastDate: string }
  | { kind: "limit"; limit: number };

export type PurchasePlan =
  | { status: "buy"; qty: number; reason: PlanReason }
  /** Enough for the days asked for, or not due yet. */
  | { status: "enough" }
  /** Neither sales nor past buying say anything about it. */
  | { status: "unknown" };

/** Up to whole packs, else up to a quantity somebody would ask for (100 g, 100 ml, 1 piece). */
export function roundToBuy(qtyBase: number, item: { baseUnit: BaseUnit; packSize: number | null }): number {
  const step = item.packSize && item.packSize > 0 ? item.packSize : item.baseUnit === "pcs" ? 1 : 100;
  // 2.0000001 packs is two packs, not three.
  return Math.max(1, Math.ceil(qtyBase / step - 1e-6)) * step;
}

/**
 * What to buy so the shop is covered for the rest of today and the next `days` days. Sales decide when a recipe
 * deducts the item; otherwise its stock figure only ever grows, so the buying habit decides.
 * A low-stock limit the owner set is always honoured on top.
 */
export function planPurchase(item: PlanInput, today: string, days: number): PurchasePlan {
  const stock = Math.max(0, item.currentQty);
  const rhythm = item.rhythm && !rhythmIsStale(item.rhythm, today) ? item.rhythm : null;
  const limit = item.lowStockThreshold;
  const atLimit = limit !== null && item.currentQty <= limit;
  /** One usual shop's worth, for when the arithmetic says "a little" but the owner says "low". */
  const usual = rhythm?.usualQty ?? item.packSize ?? 0;

  if (item.usePerDay > 0) {
    const short = item.usePerDay * days + Math.max(0, item.usePerDay - Math.max(0, item.usedToday)) - stock;
    if (short > 1e-6) {
      const reason: PlanReason = { kind: "usage", perDay: item.usePerDay, daysLeft: stock / item.usePerDay };
      return { status: "buy", qty: roundToBuy(atLimit ? Math.max(short, limit - stock) : short, item), reason };
    }
  } else if (rhythm) {
    const horizon = shiftIsoDate(today, days);
    // Overdue counts from tomorrow: a late buy is one buy, not two.
    const tomorrow = shiftIsoDate(today, 1);
    const next = rhythm.nextDate > tomorrow ? rhythm.nextDate : tomorrow;
    if (next <= horizon) {
      const times = 1 + Math.floor(daysBetween(next, horizon) / rhythm.everyDays);
      const reason: PlanReason = { kind: "rhythm", everyDays: rhythm.everyDays, lastDate: rhythm.lastDate };
      const qty = rhythm.usualQty * times;
      return { status: "buy", qty: roundToBuy(atLimit ? Math.max(qty, limit - stock) : qty, item), reason };
    }
  }

  if (atLimit) {
    return { status: "buy", qty: roundToBuy(Math.max(limit - stock, usual), item), reason: { kind: "limit", limit } };
  }
  return item.usePerDay > 0 || rhythm || limit !== null ? { status: "enough" } : { status: "unknown" };
}

// ---------------------------------------------------------------------------
// Stock typed into Expenses
// ---------------------------------------------------------------------------

/** Expense categories that are never something on a shelf, whatever the description says. */
const NOT_STOCK = new Set(["RENT", "ELECTRICITY", "GAS", "SALARY", "RIDER", "MAINTENANCE"]);
/** Words that say how much or what kind, not what. */
const FILLER = new Set(["kg", "g", "gm", "l", "ltr", "ml", "pcs", "pc", "packet", "pack", "large", "small", "medium", "the", "and", "for", "of", "with"]);

const words = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w !== "" && !FILLER.has(w) && !/^\d+(kg|g|gm|l|ltr|ml|pcs|pc)?$/.test(w));

/** "eggs" and "egg" are one word here; "glass" stays as it is. */
const stem = (word: string) => (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word);

/**
 * The first name (stock item, product or supplier) an expense seems to be about, or null.
 *
 * The category is what the owner chose to call it, so "BONE LESS" may match just the start of
 * "BONELESS CHICKEN". A description is a sentence, so it has to contain the whole name, or
 * "oil change for the bike" would match far too much.
 */
export function matchStockName<T extends { name: string }>(
  expense: { category: string; description: string },
  candidates: T[]
): T | null {
  if (NOT_STOCK.has(expense.category.trim().toUpperCase())) return null;
  const category = words(expense.category).map(stem);
  const description = words(expense.description).map(stem);
  const categoryJoined = category.join("");

  const parsed = candidates.map((c) => ({ c, parts: words(c.name).map(stem) })).filter(({ parts }) => parts.length > 0);
  const whole = parsed.find(
    ({ parts }) =>
      (categoryJoined !== "" && parts.join("") === categoryJoined) ||
      (parts.join("").length > 2 && (containsRun(category, parts) || containsRun(description, parts)))
  );
  if (whole) return whole.c;
  // Four letters or more, so "TEA" does not match every "TEA…".
  const start = categoryJoined.length >= 4 ? parsed.find(({ parts }) => parts[0] === categoryJoined) : undefined;
  return start?.c ?? null;
}

/** `needle` words in a row inside `text`, allowing one word to be typed as two ("bone less"). */
function containsRun(text: string[], needle: string[]): boolean {
  const target = needle.join("");
  for (let from = 0; from < text.length; from++) {
    let joined = "";
    for (let to = from; to < text.length && joined.length < target.length; to++) {
      joined += text[to];
      if (joined === target) return true;
    }
  }
  return false;
}
