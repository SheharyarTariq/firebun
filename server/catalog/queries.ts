import "server-only";
import { and, asc, count, countDistinct, desc, eq, gte, isNull, max, sql, sum } from "drizzle-orm";
import { getDb } from "@/db";
import { catalogProducts, inventoryItems, inventoryPurchases, settings, type ProductCategory } from "@/db/schema";
import type { ShopId } from "@/server/auth/shop";
import type { BaseUnit, DisplayUnit } from "@/utils/helper";

const n = (v: string | number | null | undefined) => Number(v ?? 0);

/** One product as a shop's picker shows it. */
export interface ShopProduct {
  id: number;
  name: string;
  brand: string | null;
  category: ProductCategory;
  baseUnit: BaseUnit;
  displayUnit: DisplayUnit;
  packSize: number | null;
  packLabel: string | null;
  /** This shop already stocks it, under this name or its own. */
  inShop: boolean;
}

/**
 * The common list for one shop's picker. The only thing it says about any shop is whether
 * this one already has the product; items other shops typed themselves are not in here.
 */
export async function listProductsForShop(shopId: ShopId): Promise<ShopProduct[]> {
  return getDb()
    .select({
      id: catalogProducts.id,
      name: catalogProducts.name,
      brand: catalogProducts.brand,
      category: catalogProducts.category,
      baseUnit: catalogProducts.baseUnit,
      displayUnit: catalogProducts.displayUnit,
      packSize: catalogProducts.packSize,
      packLabel: catalogProducts.packLabel,
      // The outer table is spelled out: with one table in the query Drizzle writes its columns
      // bare, and a bare "id" in here would mean the item's own.
      inShop: sql<boolean>`exists (
        select 1 from ${inventoryItems} i
        where i.shop_id = ${shopId}
          and (i.catalog_product_id = "catalog_products"."id" or i.name = "catalog_products"."name")
      )`,
    })
    .from(catalogProducts)
    .where(eq(catalogProducts.isActive, true))
    .orderBy(asc(catalogProducts.name));
}

/** A product with how far it has spread, for the super admin's list. */
export async function listCatalogProducts() {
  const db = getDb();
  const [products, links] = await Promise.all([
    db.select().from(catalogProducts).orderBy(desc(catalogProducts.isActive), asc(catalogProducts.name)),
    db
      .select({ productId: inventoryItems.catalogProductId, items: count(), shops: countDistinct(inventoryItems.shopId) })
      .from(inventoryItems)
      .where(sql`${inventoryItems.catalogProductId} is not null`)
      .groupBy(inventoryItems.catalogProductId),
  ]);
  const byProduct = new Map(links.map((l) => [l.productId, l]));
  return products.map((p) => ({ ...p, items: byProduct.get(p.id)?.items ?? 0, shops: byProduct.get(p.id)?.shops ?? 0 }));
}

export type CatalogProductRow = Awaited<ReturnType<typeof listCatalogProducts>>[number];

/** What shops call a product, one row per name, for the product's own sheet. */
export interface LinkedName {
  productId: number;
  name: string;
  shops: number;
}

export async function listLinkedNames(): Promise<LinkedName[]> {
  const rows = await getDb()
    .select({ productId: inventoryItems.catalogProductId, name: inventoryItems.name, shops: countDistinct(inventoryItems.shopId) })
    .from(inventoryItems)
    .where(sql`${inventoryItems.catalogProductId} is not null`)
    .groupBy(inventoryItems.catalogProductId, inventoryItems.name)
    .orderBy(asc(inventoryItems.name));
  return rows.map((r) => ({ productId: r.productId as number, name: r.name, shops: r.shops }));
}

/** An item one or more shops typed themselves that is not matched to the common list. */
export interface UnmatchedItem {
  name: string;
  baseUnit: BaseUnit;
  displayUnit: DisplayUnit;
  /** From the shop that added it last; only a starting point for the form. */
  packSize: number | null;
  packLabel: string | null;
  shops: number;
  shopNames: string[];
  /** Rupees spent on it since `since`. */
  spend: number;
  lastBought: string | null;
  skipped: boolean;
}

/** Unmatched items grouped by name and unit across shops, biggest spend first. */
export async function listUnmatchedItems(since: string): Promise<UnmatchedItem[]> {
  const db = getDb();
  const [groups, spendRows] = await Promise.all([
    db
      .select({
        name: inventoryItems.name,
        baseUnit: inventoryItems.baseUnit,
        displayUnit: sql<DisplayUnit>`(array_agg(${inventoryItems.displayUnit} order by ${inventoryItems.id} desc))[1]`,
        packSize: sql<string | null>`(array_agg(${inventoryItems.packSize} order by ${inventoryItems.packSize} is null, ${inventoryItems.id} desc))[1]`,
        packLabel: sql<string | null>`(array_agg(${inventoryItems.packLabel} order by ${inventoryItems.packSize} is null, ${inventoryItems.id} desc))[1]`,
        shops: countDistinct(inventoryItems.shopId),
        shopNames: sql<string[]>`array_agg(distinct ${settings.shopName})`,
        // A shop that adds the same name later brings it back for another look.
        skipped: sql<boolean>`bool_and(${inventoryItems.catalogSkipped})`,
      })
      .from(inventoryItems)
      .innerJoin(settings, eq(settings.shopId, inventoryItems.shopId))
      .where(isNull(inventoryItems.catalogProductId))
      .groupBy(inventoryItems.name, inventoryItems.baseUnit),
    db
      .select({
        name: inventoryItems.name,
        baseUnit: inventoryItems.baseUnit,
        spend: sum(inventoryPurchases.totalCost),
        lastBought: max(inventoryPurchases.purchaseDate),
      })
      .from(inventoryPurchases)
      .innerJoin(inventoryItems, eq(inventoryItems.id, inventoryPurchases.inventoryItemId))
      .where(
        and(isNull(inventoryItems.catalogProductId), isNull(inventoryPurchases.voidedAt), gte(inventoryPurchases.purchaseDate, since))
      )
      .groupBy(inventoryItems.name, inventoryItems.baseUnit),
  ]);
  const key = (r: { name: string; baseUnit: string }) => `${r.baseUnit}|${r.name}`;
  const spendBy = new Map(spendRows.map((r) => [key(r), r]));
  return groups
    .map((g) => ({
      ...g,
      packSize: g.packSize === null ? null : Number(g.packSize),
      spend: n(spendBy.get(key(g))?.spend),
      lastBought: spendBy.get(key(g))?.lastBought ?? null,
    }))
    .sort((a, b) => b.spend - a.spend || a.name.localeCompare(b.name));
}

/** Names nobody has looked at yet, for the number on the platform's front page. */
export async function countUnmatchedItems(): Promise<number> {
  const [row] = await getDb()
    .select({ n: sql<number>`count(distinct (${inventoryItems.name}, ${inventoryItems.baseUnit}))::int` })
    .from(inventoryItems)
    .where(and(isNull(inventoryItems.catalogProductId), eq(inventoryItems.catalogSkipped, false)));
  return row?.n ?? 0;
}
