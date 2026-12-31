import "server-only";
import { and, asc, desc, eq, gt, gte, isNull, lt, ne, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { inventoryItems, inventoryPurchases, orders, purchaseBills, stockMovements, suppliers } from "@/db/schema";
import type { ShopId } from "@/server/auth/shop";
import { config } from "@/config";
import { buyingRhythm, planPurchase, type BuyDay, type PlanReason } from "@/utils/buying";
import { shiftIsoDate } from "@/utils/helper";
import { lastPurchases } from "./bills";

/** Trading days the average use is taken over. */
const USAGE_DAYS = 14;
/** How far back those days may lie: a shop closed for a fortnight still has a usual week. */
const USAGE_LOOKBACK = 60;
/** Enough to see the rhythm of something bought once a month. */
const PURCHASE_LOOKBACK = 180;

export interface ToBuyLine {
  itemId: number;
  name: string;
  baseUnit: "g" | "ml" | "pcs";
  displayUnit: "kg" | "g" | "L" | "ml" | "pcs";
  packSize: number | null;
  packLabel: string | null;
  currentQty: number;
  /** Base units, already whole packs where it has a pack. */
  qty: number;
  reason: PlanReason;
  /** From its latest bill that named one. */
  supplier: string | null;
  supplierPhone: string | null;
  /** qty × the last price paid; null when it was never bought. */
  cost: number | null;
}

export interface ToBuyList {
  lines: ToBuyLine[];
  /** Active items neither sales nor buying say anything about yet. */
  unknown: { itemId: number; name: string }[];
}

/**
 * The shop's trading days the usage average runs over, newest first: days with at least one
 * order that was not cancelled. Today is still going, so it only counts for a shop whose very
 * first day this is.
 */
async function tradingDays(shopId: ShopId, today: string): Promise<string[]> {
  const rows = await getDb()
    .selectDistinct({ day: orders.businessDate })
    .from(orders)
    .where(
      and(eq(orders.shopId, shopId), ne(orders.status, "cancelled"), gte(orders.businessDate, shiftIsoDate(today, -USAGE_LOOKBACK)))
    )
    .orderBy(desc(orders.businessDate))
    .limit(USAGE_DAYS + 1);
  const days = rows.map((r) => r.day);
  const past = days.filter((d) => d < today).slice(0, USAGE_DAYS);
  return past.length > 0 ? past : days.slice(0, 1);
}

/**
 * Base units of each item used per trading day: what orders took out net of what edits and
 * cancellations put back, plus anything thrown away. Zero or less means sales do not use it.
 */
async function dailyUse(shopId: ShopId, today: string): Promise<Map<number, { perDay: number; today: number }>> {
  const days = await tradingDays(shopId, today);
  if (days.length === 0) return new Map();
  const from = days[days.length - 1];
  const to = days[0];
  // An order's rows belong to its business day, whenever they were written; wastage entered by
  // hand has no order, so it goes by the calendar day.
  const day = sql`coalesce(${orders.businessDate}, (${stockMovements.createdAt} at time zone ${config.timeZone})::date)`;
  const inSpan = sql`${day} between ${from}::date and ${to}::date`;
  const rows = await getDb()
    .select({
      itemId: stockMovements.inventoryItemId,
      used: sql<string>`-coalesce(sum(${stockMovements.quantityDelta}) filter (where ${inSpan}), 0)`,
      sold: sql<string>`-coalesce(sum(${stockMovements.quantityDelta}) filter (where ${inSpan} and ${stockMovements.type} <> 'wastage'), 0)`,
      today: sql<string>`-coalesce(sum(${stockMovements.quantityDelta}) filter (where ${day} = ${today}::date and ${stockMovements.type} <> 'wastage'), 0)`,
      firstSold: sql<string | null>`(min(${day}) filter (where ${stockMovements.type} = 'sale'))::text`,
    })
    .from(stockMovements)
    .leftJoin(
      orders,
      and(
        eq(stockMovements.referenceType, "order"),
        eq(stockMovements.referenceId, orders.id),
        eq(stockMovements.shopId, orders.shopId)
      )
    )
    .where(
      and(
        eq(stockMovements.shopId, shopId),
        sql`${stockMovements.type} in ('sale', 'sale_reversal', 'wastage')`
      )
    )
    .groupBy(stockMovements.inventoryItemId);
  return new Map(
    rows
      // Wastage alone is an accident, not a rate of use.
      .filter((r) => Number(r.sold) > 0)
      .map((r) => {
        // Something new on the menu is averaged over the days it has been sold, not the shop's.
        const sellingDays = days.filter((d) => d >= (r.firstSold ?? from)).length;
        return [r.itemId, { perDay: Number(r.used) / Math.max(1, sellingDays), today: Number(r.today) }];
      })
  );
}

/** Purchases per item and day, oldest first, for `buyingRhythm`. */
async function buyDays(shopId: ShopId, today: string): Promise<Map<number, BuyDay[]>> {
  const rows = await getDb()
    .select({
      itemId: inventoryPurchases.inventoryItemId,
      date: inventoryPurchases.purchaseDate,
      qty: sql<string>`sum(${inventoryPurchases.quantityBase})`,
    })
    .from(inventoryPurchases)
    .where(
      and(
        eq(inventoryPurchases.shopId, shopId),
        isNull(inventoryPurchases.voidedAt),
        gt(inventoryPurchases.purchaseDate, shiftIsoDate(today, -PURCHASE_LOOKBACK)),
        // Business days start late; a purchase typed after midnight is not in the future.
        lt(inventoryPurchases.purchaseDate, shiftIsoDate(today, 2))
      )
    )
    .groupBy(inventoryPurchases.inventoryItemId, inventoryPurchases.purchaseDate)
    .orderBy(asc(inventoryPurchases.purchaseDate));
  const byItem = new Map<number, BuyDay[]>();
  for (const r of rows) byItem.set(r.itemId, [...(byItem.get(r.itemId) ?? []), { date: r.date, qty: Number(r.qty) }]);
  return byItem;
}

/** Who each item was last bought from, among the suppliers the shop still uses. */
async function usualSuppliers(shopId: ShopId): Promise<Map<number, { name: string; phone: string | null }>> {
  const rows = await getDb()
    .selectDistinctOn([inventoryPurchases.inventoryItemId], {
      itemId: inventoryPurchases.inventoryItemId,
      name: suppliers.name,
      phone: suppliers.phone,
    })
    .from(inventoryPurchases)
    .innerJoin(purchaseBills, eq(purchaseBills.id, inventoryPurchases.billId))
    .innerJoin(suppliers, eq(suppliers.id, purchaseBills.supplierId))
    .where(and(eq(inventoryPurchases.shopId, shopId), isNull(inventoryPurchases.voidedAt), eq(suppliers.isActive, true)))
    .orderBy(inventoryPurchases.inventoryItemId, desc(inventoryPurchases.purchaseDate), desc(inventoryPurchases.id));
  return new Map(rows.map((r) => [r.itemId, { name: r.name, phone: r.phone }]));
}

/** What to buy to be covered for the next `days` days (`planPurchase` has the rules). */
export async function getToBuyList(shopId: ShopId, today: string, days: number): Promise<ToBuyList> {
  const [items, use, buys, supplierBy, last] = await Promise.all([
    getDb()
      .select()
      .from(inventoryItems)
      .where(and(eq(inventoryItems.shopId, shopId), eq(inventoryItems.isActive, true)))
      .orderBy(asc(inventoryItems.name)),
    dailyUse(shopId, today),
    buyDays(shopId, today),
    usualSuppliers(shopId),
    lastPurchases(shopId),
  ]);

  const lines: ToBuyLine[] = [];
  const unknown: ToBuyList["unknown"] = [];
  for (const item of items) {
    const plan = planPurchase(
      {
        baseUnit: item.baseUnit,
        packSize: item.packSize,
        currentQty: item.currentQty,
        lowStockThreshold: item.lowStockThreshold,
        usePerDay: use.get(item.id)?.perDay ?? 0,
        usedToday: use.get(item.id)?.today ?? 0,
        rhythm: buyingRhythm(buys.get(item.id) ?? []),
      },
      today,
      days
    );
    if (plan.status === "unknown") unknown.push({ itemId: item.id, name: item.name });
    if (plan.status !== "buy") continue;
    const supplier = supplierBy.get(item.id);
    const price = last.get(item.id)?.unitCost ?? null;
    lines.push({
      itemId: item.id,
      name: item.name,
      baseUnit: item.baseUnit,
      displayUnit: item.displayUnit,
      packSize: item.packSize,
      packLabel: item.packLabel,
      currentQty: item.currentQty,
      qty: plan.qty,
      reason: plan.reason,
      supplier: supplier?.name ?? null,
      supplierPhone: supplier?.phone ?? null,
      cost: price === null ? null : plan.qty * price,
    });
  }
  return { lines, unknown };
}
