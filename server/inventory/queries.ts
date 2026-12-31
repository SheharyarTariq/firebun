import "server-only";
import { cache } from "react";
import { and, asc, count, desc, eq, getTableColumns, sql, sum } from "drizzle-orm";
import { getDb } from "@/db";
import { inventoryItems, inventoryPurchases, menuItems, menuItemVariants, recipes, stockMovements } from "@/db/schema";
import type { ShopId } from "@/server/auth/shop";
import { listSupplierChoices } from "./bills";

/** true when the owner set a limit and stock is at or below it. */
const neededExpr = sql<boolean>`(${inventoryItems.lowStockThreshold} is not null and ${inventoryItems.currentQty} <= ${inventoryItems.lowStockThreshold})`;

export async function listInventoryItems(shopId: ShopId) {
  return getDb()
    .select({ ...getTableColumns(inventoryItems), needed: neededExpr })
    .from(inventoryItems)
    .where(eq(inventoryItems.shopId, shopId))
    .orderBy(desc(inventoryItems.isActive), desc(neededExpr), asc(inventoryItems.name));
}

export type InventoryListItem = Awaited<ReturnType<typeof listInventoryItems>>[number];

export interface InventoryAttention {
  /** Active items at or below their low-stock limit (tab badge). */
  needed: number;
  /** Active items whose ledger went below zero — a count is overdue (badge turns red). */
  negative: number;
}

export async function countInventoryAttention(shopId: ShopId): Promise<InventoryAttention> {
  const [row] = await getDb()
    .select({
      needed: count(sql`case when ${neededExpr} then 1 end`),
      negative: count(sql`case when ${inventoryItems.currentQty} < 0 then 1 end`),
    })
    .from(inventoryItems)
    .where(and(eq(inventoryItems.shopId, shopId), eq(inventoryItems.isActive, true)));
  return { needed: row?.needed ?? 0, negative: row?.negative ?? 0 };
}

/**
 * Memoised per request: generateMetadata and the page both call it. Once the item is found
 * in the shop, its movements, purchases and recipes are too — the two-column foreign keys
 * keep every row pointing at it in the same shop.
 */
export const getInventoryItemDetails = cache(async (shopId: ShopId, id: number) => {
  const db = getDb();
  const item = await db.query.inventoryItems.findFirst({
    where: and(eq(inventoryItems.id, id), eq(inventoryItems.shopId, shopId)),
  });
  if (!item) return null;

  const [movements, purchases, recipeUsages, [movementStats], [purchaseStats], suppliers] = await Promise.all([
    db.query.stockMovements.findMany({
      where: eq(stockMovements.inventoryItemId, id),
      orderBy: [desc(stockMovements.createdAt), desc(stockMovements.id)],
      limit: 100,
      with: { createdByUser: { columns: { name: true } } },
    }),
    db.query.inventoryPurchases.findMany({
      where: eq(inventoryPurchases.inventoryItemId, id),
      orderBy: [desc(inventoryPurchases.purchasedAt), desc(inventoryPurchases.id)],
      limit: 50,
      with: { createdByUser: { columns: { name: true } } },
    }),
    // Named, so a blocked delete can point at the recipes instead of just counting them,
    // and so archiving can warn when a sellable item would go on deducting this.
    db
      .select({
        recipeId: recipes.id,
        menuItemId: menuItems.id,
        menuItemName: menuItems.name,
        variantName: menuItemVariants.name,
        isLive: sql<boolean>`(${menuItems.isActive} and ${menuItemVariants.isActive})`,
      })
      .from(recipes)
      .innerJoin(menuItemVariants, eq(menuItemVariants.id, recipes.variantId))
      .innerJoin(menuItems, eq(menuItems.id, menuItemVariants.menuItemId))
      .where(eq(recipes.inventoryItemId, id))
      .orderBy(asc(menuItems.name), asc(menuItemVariants.sortOrder)),
    // Counted in the database, not from the lists above: those stop at 100 and 50 rows, so a
    // busy item's older sales would drop out and the page would offer a delete that the
    // server then refuses — or quote a smaller bill than the delete actually erases.
    db
      .select({
        total: count(),
        sold: count(sql`case when ${stockMovements.type} in ('sale', 'sale_reversal') then 1 end`),
      })
      .from(stockMovements)
      .where(eq(stockMovements.inventoryItemId, id)),
    db
      .select({
        total: count(),
        // Voided purchases are already out of the finance reports, so only live ones are money
        // that would vanish from a past period.
        spend: sum(sql`case when ${inventoryPurchases.voidedAt} is null then ${inventoryPurchases.totalCost} else 0 end`),
      })
      .from(inventoryPurchases)
      .where(eq(inventoryPurchases.inventoryItemId, id)),
    listSupplierChoices(shopId),
  ]);

  // What blocks a delete and what it would destroy, so the page can say so before the tap.
  return {
    item,
    movements,
    purchases,
    recipeUsages,
    suppliers,
    usedInOrders: (movementStats?.sold ?? 0) > 0,
    deleteCost: {
      purchases: purchaseStats?.total ?? 0,
      purchaseSpend: Number(purchaseStats?.spend ?? 0),
      movements: movementStats?.total ?? 0,
    },
  };
});

export type InventoryItemDetails = NonNullable<
  Awaited<ReturnType<typeof getInventoryItemDetails>>
>;
export type MovementRow = InventoryItemDetails["movements"][number];
export type PurchaseRow = InventoryItemDetails["purchases"][number];
export type RecipeUsage = InventoryItemDetails["recipeUsages"][number];
