import { sql } from "drizzle-orm";
import { check, integer, pgTable, text } from "drizzle-orm/pg-core";
import { createdAt, id } from "./_columns";

export const SHOP_STATUSES = ["pending", "active", "suspended"] as const;
export type ShopStatus = (typeof SHOP_STATUSES)[number];

/**
 * One row per business on the platform. Everything a shop owns — menu, stock, orders,
 * customers, expenses, its settings row and its staff — carries `shop_id`, and every query
 * filters on it (see `server/auth/shop.ts`). The shop's display name lives in
 * `settings.shop_name`, which its admin edits and the receipt already prints.
 *
 * A shop that registered itself is `pending` until the super admin approves it. A pending or
 * suspended shop's people cannot sign in or use a session they already have
 * (`getCurrentUser`); its data is kept untouched.
 */
export const shops = pgTable(
  "shops",
  {
    id: id(),
    status: text({ enum: SHOP_STATUSES }).notNull().default("active"),
    /** Scrambled address a waiting shop registered from, to cap one sender; cleared on approval. */
    registeredFrom: text(),
    createdAt: createdAt(),
  },
  (t) => [check("shops_status_check", sql`${t.status} in ('pending', 'active', 'suspended')`)]
).enableRLS();

/**
 * The tenant key on every shop-owned table. Child tables also reach their parent through a
 * two-column foreign key `(shop_id, parent_id) → parent (shop_id, id)`, so the database
 * itself refuses a row that links two shops (shop A's burger using shop B's cheese).
 */
export const shopRef = () =>
  integer()
    .notNull()
    .references(() => shops.id, { onDelete: "restrict" });

export type Shop = typeof shops.$inferSelect;
