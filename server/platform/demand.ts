import "server-only";
import { and, asc, countDistinct, eq, gte, isNotNull, isNull, lte, sql, sum } from "drizzle-orm";
import { getDb } from "@/db";
import {
  catalogProducts,
  inventoryItems,
  inventoryPurchases,
  settings,
  shops,
  type CatalogProduct,
  type ProductCategory,
  type ShopStatus,
} from "@/db/schema";
import { buyingRhythm, rhythmIsStale, type BuyDay } from "@/utils/buying";
import { shiftIsoDate, type BaseUnit, type DateRange } from "@/utils/helper";

/**
 * What shops buy, added up across the platform through the common product list. Super admin
 * only. It reads purchases and where a shop is — never a shop's sales, profit or customers.
 */

const n = (v: string | number | null | undefined) => Number(v ?? 0);

/** How far back a shop's buying rhythm is read, whatever period is on screen. */
const RHYTHM_LOOKBACK = 180;

const boughtIn = (range: DateRange) =>
  and(
    isNull(inventoryPurchases.voidedAt),
    gte(inventoryPurchases.purchaseDate, range.from),
    lte(inventoryPurchases.purchaseDate, range.to)
  );

export interface DemandRow {
  /** Null for something shops typed themselves that is not matched yet. */
  productId: number | null;
  name: string;
  category: ProductCategory | null;
  baseUnit: BaseUnit;
  packSize: number | null;
  packLabel: string | null;
  quantity: number;
  spend: number;
  /** spend ÷ quantity, per base unit. */
  averageUnitCost: number;
  shops: number;
  /** "JOHAR TOWN, LAHORE" */
  places: string[];
}

export interface Demand {
  rows: DemandRow[];
  spend: number;
  shops: number;
}

/**
 * Every product bought in the period, biggest spend first. Items nobody has matched are in
 * the list under their own name, so the total is all the stock the shops bought. `city`
 * narrows it to shops there.
 */
export async function getDemand(range: DateRange, city?: string): Promise<Demand> {
  const where = and(boughtIn(range), city ? eq(settings.city, city) : undefined);
  const db = getDb();
  const [rows, [total]] = await Promise.all([
    db
      .select({
        productId: catalogProducts.id,
        // A product groups by its id; an unmatched item by what the shop called it.
        name: sql<string>`coalesce(${catalogProducts.name}, ${inventoryItems.name})`,
        category: catalogProducts.category,
        baseUnit: inventoryItems.baseUnit,
        packSize: catalogProducts.packSize,
        packLabel: catalogProducts.packLabel,
        quantity: sum(inventoryPurchases.quantityBase),
        spend: sum(inventoryPurchases.totalCost),
        shops: countDistinct(inventoryPurchases.shopId),
        places: sql<string[]>`array_agg(distinct concat_ws(', ', ${settings.area}, ${settings.city}))`,
      })
      .from(inventoryPurchases)
      .innerJoin(inventoryItems, eq(inventoryItems.id, inventoryPurchases.inventoryItemId))
      .innerJoin(settings, eq(settings.shopId, inventoryPurchases.shopId))
      .leftJoin(catalogProducts, eq(catalogProducts.id, inventoryItems.catalogProductId))
      .where(where)
      .groupBy(catalogProducts.id, sql`coalesce(${catalogProducts.name}, ${inventoryItems.name})`, inventoryItems.baseUnit)
      .orderBy(sql`sum(${inventoryPurchases.totalCost}) desc`, sql`coalesce(${catalogProducts.name}, ${inventoryItems.name})`),
    db
      .select({ spend: sum(inventoryPurchases.totalCost), shops: countDistinct(inventoryPurchases.shopId) })
      .from(inventoryPurchases)
      .innerJoin(settings, eq(settings.shopId, inventoryPurchases.shopId))
      .where(where),
  ]);
  return {
    rows: rows.map((r) => {
      const quantity = n(r.quantity);
      const spend = n(r.spend);
      return {
        ...r,
        quantity,
        spend,
        averageUnitCost: quantity > 0 ? spend / quantity : 0,
        places: (r.places ?? []).filter(Boolean),
      };
    }),
    spend: n(total?.spend),
    shops: total?.shops ?? 0,
  };
}

/** Cities with at least one shop, for the filter. */
export async function listCities(): Promise<string[]> {
  const rows = await getDb().selectDistinct({ city: settings.city }).from(settings).where(isNotNull(settings.city)).orderBy(asc(settings.city));
  return rows.map((r) => r.city).filter((c): c is string => Boolean(c));
}

export interface ProductShop {
  shopId: number;
  shopName: string;
  phone: string | null;
  city: string | null;
  area: string | null;
  status: ShopStatus;
  /** What this shop calls it. */
  itemNames: string[];
  /** In the period; 0 when it stocks the product but bought none. */
  quantity: number;
  spend: number;
  averageUnitCost: number | null;
  /** Any time, not just in the period. */
  lastBought: string | null;
  lastUnitCost: number | null;
  /** Expected from its own rhythm; null without a habit, or when it stopped buying. */
  nextDate: string | null;
  everyDays: number | null;
  usualQty: number | null;
}

/** One product and every shop that stocks it, the next to run out first. Null for an unknown id. */
export async function getProductDemand(
  productId: number,
  range: DateRange,
  today: string
): Promise<{ product: CatalogProduct; shops: ProductShop[] } | null> {
  const db = getDb();
  const [product] = await db.select().from(catalogProducts).where(eq(catalogProducts.id, productId));
  if (!product) return null;

  const mine = eq(inventoryItems.catalogProductId, productId);
  const [stockists, inPeriod, recent, latest] = await Promise.all([
    db
      .select({
        shopId: shops.id,
        shopName: settings.shopName,
        phone: settings.phone,
        city: settings.city,
        area: settings.area,
        status: shops.status,
        itemNames: sql<string[]>`array_agg(${inventoryItems.name} order by ${inventoryItems.name})`,
      })
      .from(inventoryItems)
      .innerJoin(shops, eq(shops.id, inventoryItems.shopId))
      .innerJoin(settings, eq(settings.shopId, shops.id))
      .where(mine)
      .groupBy(shops.id, settings.shopId),
    db
      .select({
        shopId: inventoryPurchases.shopId,
        quantity: sum(inventoryPurchases.quantityBase),
        spend: sum(inventoryPurchases.totalCost),
      })
      .from(inventoryPurchases)
      .innerJoin(inventoryItems, eq(inventoryItems.id, inventoryPurchases.inventoryItemId))
      .where(and(mine, boughtIn(range)))
      .groupBy(inventoryPurchases.shopId),
    db
      .select({
        shopId: inventoryPurchases.shopId,
        date: inventoryPurchases.purchaseDate,
        qty: sum(inventoryPurchases.quantityBase),
      })
      .from(inventoryPurchases)
      .innerJoin(inventoryItems, eq(inventoryItems.id, inventoryPurchases.inventoryItemId))
      .where(and(mine, boughtIn({ from: shiftIsoDate(today, -RHYTHM_LOOKBACK), to: shiftIsoDate(today, 1) })))
      .groupBy(inventoryPurchases.shopId, inventoryPurchases.purchaseDate),
    db
      .selectDistinctOn([inventoryPurchases.shopId], {
        shopId: inventoryPurchases.shopId,
        date: inventoryPurchases.purchaseDate,
        unitCost: inventoryPurchases.unitCost,
      })
      .from(inventoryPurchases)
      .innerJoin(inventoryItems, eq(inventoryItems.id, inventoryPurchases.inventoryItemId))
      .where(and(mine, isNull(inventoryPurchases.voidedAt)))
      .orderBy(inventoryPurchases.shopId, sql`${inventoryPurchases.purchaseDate} desc`, sql`${inventoryPurchases.id} desc`),
  ]);

  const periodBy = new Map(inPeriod.map((r) => [r.shopId, r]));
  const latestBy = new Map(latest.map((r) => [r.shopId, r]));
  const daysBy = new Map<number, BuyDay[]>();
  for (const r of recent) daysBy.set(r.shopId, [...(daysBy.get(r.shopId) ?? []), { date: r.date, qty: n(r.qty) }]);

  const rows = stockists.map((s): ProductShop => {
    const quantity = n(periodBy.get(s.shopId)?.quantity);
    const spend = n(periodBy.get(s.shopId)?.spend);
    const habit = buyingRhythm(daysBy.get(s.shopId) ?? []);
    const rhythm = habit && !rhythmIsStale(habit, today) ? habit : null;
    return {
      ...s,
      quantity,
      spend,
      averageUnitCost: quantity > 0 ? spend / quantity : null,
      lastBought: latestBy.get(s.shopId)?.date ?? null,
      lastUnitCost: latestBy.get(s.shopId)?.unitCost ?? null,
      nextDate: rhythm?.nextDate ?? null,
      everyDays: rhythm?.everyDays ?? null,
      usualQty: rhythm?.usualQty ?? null,
    };
  });
  // Who to call first: the next to need it, then the biggest buyers.
  rows.sort((a, b) => (a.nextDate ?? "9999").localeCompare(b.nextDate ?? "9999") || b.spend - a.spend || a.shopName.localeCompare(b.shopName));
  return { product, shops: rows };
}
