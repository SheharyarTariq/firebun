import "server-only";
import { cache } from "react";
import { and, asc, count, desc, eq, inArray, isNull, max, sql, sum } from "drizzle-orm";
import { getDb } from "@/db";
import { inventoryItems, inventoryPurchases, purchaseBills, suppliers } from "@/db/schema";
import type { ShopId } from "@/server/auth/shop";

const n = (v: string | number | null | undefined) => Number(v ?? 0);

/** What the shop paid for an item last time, to fill in the unit and question an odd price. */
export interface LastPurchase {
  unitCost: number;
  enteredUnit: string;
  purchaseDate: string;
}

export interface BillItem {
  id: number;
  name: string;
  baseUnit: "g" | "ml" | "pcs";
  displayUnit: "kg" | "g" | "L" | "ml" | "pcs";
  packSize: number | null;
  packLabel: string | null;
  /** How often it has been bought: the picker lists regulars first. */
  bought: number;
  last: LastPurchase | null;
}

/** The latest purchase per item. Free goods are skipped: Rs 0 says nothing about the price. */
export async function lastPurchases(shopId: ShopId, itemIds?: number[]): Promise<Map<number, LastPurchase>> {
  if (itemIds?.length === 0) return new Map();
  const rows = await getDb()
    .selectDistinctOn([inventoryPurchases.inventoryItemId], {
      itemId: inventoryPurchases.inventoryItemId,
      unitCost: inventoryPurchases.unitCost,
      enteredUnit: inventoryPurchases.enteredUnit,
      purchaseDate: inventoryPurchases.purchaseDate,
    })
    .from(inventoryPurchases)
    .where(
      and(
        eq(inventoryPurchases.shopId, shopId),
        isNull(inventoryPurchases.voidedAt),
        sql`${inventoryPurchases.totalCost} > 0`,
        itemIds ? inArray(inventoryPurchases.inventoryItemId, itemIds) : undefined
      )
    )
    .orderBy(inventoryPurchases.inventoryItemId, desc(inventoryPurchases.purchaseDate), desc(inventoryPurchases.id));
  return new Map(rows.map(({ itemId, ...last }) => [itemId, last]));
}

/** Everything the bill screen picks from: the shop's active items and suppliers. */
export async function getBillChoices(shopId: ShopId): Promise<{ items: BillItem[]; suppliers: SupplierChoice[] }> {
  const db = getDb();
  const [items, counts, last, supplierRows] = await Promise.all([
    db
      .select({
        id: inventoryItems.id,
        name: inventoryItems.name,
        baseUnit: inventoryItems.baseUnit,
        displayUnit: inventoryItems.displayUnit,
        packSize: inventoryItems.packSize,
        packLabel: inventoryItems.packLabel,
      })
      .from(inventoryItems)
      .where(and(eq(inventoryItems.shopId, shopId), eq(inventoryItems.isActive, true)))
      .orderBy(asc(inventoryItems.name)),
    db
      .select({ itemId: inventoryPurchases.inventoryItemId, bought: count() })
      .from(inventoryPurchases)
      .where(and(eq(inventoryPurchases.shopId, shopId), isNull(inventoryPurchases.voidedAt)))
      .groupBy(inventoryPurchases.inventoryItemId),
    lastPurchases(shopId),
    listSupplierChoices(shopId),
  ]);
  const boughtBy = new Map(counts.map((c) => [c.itemId, c.bought]));
  return {
    items: items.map((i) => ({ ...i, bought: boughtBy.get(i.id) ?? 0, last: last.get(i.id) ?? null })),
    suppliers: supplierRows,
  };
}

export interface SupplierChoice {
  id: number;
  name: string;
}

/** Active suppliers, the ones used most first. */
export async function listSupplierChoices(shopId: ShopId): Promise<SupplierChoice[]> {
  return getDb()
    .select({ id: suppliers.id, name: suppliers.name })
    .from(suppliers)
    .leftJoin(purchaseBills, eq(purchaseBills.supplierId, suppliers.id))
    .where(and(eq(suppliers.shopId, shopId), eq(suppliers.isActive, true)))
    .groupBy(suppliers.id)
    .orderBy(desc(count(purchaseBills.id)), asc(suppliers.name));
}

export const BILLS_PAGE_SIZE = 50;

/** Bills, newest first. A voided line is struck from the total, as it is in Finance. */
export async function listBills(shopId: ShopId, page: number) {
  const db = getDb();
  const [rows, [totals]] = await Promise.all([
    db
      .select({
        id: purchaseBills.id,
        billDate: purchaseBills.billDate,
        supplier: suppliers.name,
        lines: count(inventoryPurchases.id),
        total: sql<string>`coalesce(sum(${inventoryPurchases.totalCost}) filter (where ${inventoryPurchases.voidedAt} is null), 0)`,
        items: sql<string[] | null>`array_agg(${inventoryItems.name} order by ${inventoryPurchases.totalCost} desc)`,
      })
      .from(purchaseBills)
      .leftJoin(suppliers, eq(suppliers.id, purchaseBills.supplierId))
      .leftJoin(inventoryPurchases, eq(inventoryPurchases.billId, purchaseBills.id))
      .leftJoin(inventoryItems, eq(inventoryItems.id, inventoryPurchases.inventoryItemId))
      .where(eq(purchaseBills.shopId, shopId))
      .groupBy(purchaseBills.id, suppliers.name)
      .orderBy(desc(purchaseBills.billDate), desc(purchaseBills.id))
      .limit(BILLS_PAGE_SIZE)
      .offset((page - 1) * BILLS_PAGE_SIZE),
    db.select({ bills: count() }).from(purchaseBills).where(eq(purchaseBills.shopId, shopId)),
  ]);
  return {
    bills: rows.map((r) => ({ ...r, total: n(r.total), items: (r.items ?? []).filter(Boolean) })),
    total: totals?.bills ?? 0,
  };
}

export type BillRow = Awaited<ReturnType<typeof listBills>>["bills"][number];

/** One bill with its lines, or null when this shop has no such bill. */
export const getBill = cache(async (shopId: ShopId, id: number) => {
  const bill = await getDb().query.purchaseBills.findFirst({
    where: and(eq(purchaseBills.id, id), eq(purchaseBills.shopId, shopId)),
    with: {
      supplier: { columns: { name: true, phone: true } },
      createdByUser: { columns: { name: true } },
      lines: {
        orderBy: [asc(inventoryPurchases.id)],
        with: { item: { columns: { id: true, name: true, baseUnit: true, displayUnit: true, packLabel: true } } },
      },
    },
  });
  return bill ?? null;
});

export type BillFull = NonNullable<Awaited<ReturnType<typeof getBill>>>;

/** The shop's suppliers with what was bought from each, most recent first. */
export async function listSuppliers(shopId: ShopId) {
  const rows = await getDb()
    .select({
      id: suppliers.id,
      name: suppliers.name,
      phone: suppliers.phone,
      isActive: suppliers.isActive,
      bills: sql<number>`count(distinct ${purchaseBills.id})::int`,
      spent: sum(sql`case when ${inventoryPurchases.voidedAt} is null then ${inventoryPurchases.totalCost} else 0 end`),
      lastBought: max(purchaseBills.billDate),
    })
    .from(suppliers)
    .leftJoin(purchaseBills, eq(purchaseBills.supplierId, suppliers.id))
    .leftJoin(inventoryPurchases, eq(inventoryPurchases.billId, purchaseBills.id))
    .where(eq(suppliers.shopId, shopId))
    .groupBy(suppliers.id)
    .orderBy(desc(suppliers.isActive), sql`max(${purchaseBills.billDate}) desc nulls last`, asc(suppliers.name));
  return rows.map((r) => ({ ...r, spent: n(r.spent) }));
}

export type SupplierRow = Awaited<ReturnType<typeof listSuppliers>>[number];
