import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { inventoryItems, menuItems, orders, settings, users } from "@/db/schema";
import type { ShopId } from "@/server/auth/shop";

/** How far a new shop has got; `hasOrders` means it is up and running. */
export interface SetupProgress {
  hasStock: boolean;
  hasMenu: boolean;
  hasStaff: boolean;
  hasOrders: boolean;
}

export async function getSetupProgress(shopId: ShopId): Promise<SetupProgress> {
  const db = getDb();
  const some = (table: typeof inventoryItems | typeof menuItems | typeof orders) =>
    sql<boolean>`exists (${db.select({ one: sql`1` }).from(table).where(eq(table.shopId, shopId))})`;
  const [row] = await db
    .select({
      hasStock: some(inventoryItems),
      hasMenu: some(menuItems),
      hasStaff: sql<boolean>`exists (${db
        .select({ one: sql`1` })
        .from(users)
        .where(and(eq(users.shopId, shopId), eq(users.role, "staff")))})`,
      hasOrders: some(orders),
    })
    .from(settings)
    .where(eq(settings.shopId, shopId));
  return row ?? { hasStock: false, hasMenu: false, hasStaff: false, hasOrders: false };
}
