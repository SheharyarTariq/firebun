import { boolean, date, foreignKey, index, integer, pgTable, text, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "./_columns";
import { shopRef } from "./shops";
import { users } from "./users";

/** Who a shop buys from. Each shop keeps its own list. */
export const suppliers = pgTable(
  "suppliers",
  {
    id: id(),
    shopId: shopRef(),
    name: text().notNull(),
    /** Normalised (`normalisePhone`), so call and WhatsApp links work. */
    phone: text(),
    /** Off = not offered on a new bill; its old bills keep it. */
    isActive: boolean().notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("suppliers_shop_id_id_key").on(t.shopId, t.id),
    uniqueIndex("suppliers_shop_name_idx").on(t.shopId, t.name),
  ]
).enableRLS();

/**
 * One trip or delivery: a supplier, a date and the purchase lines on it
 * (`inventory_purchases.bill_id`). The total is the sum of its lines, never stored. Purchases
 * from before bills existed have no bill.
 */
export const purchaseBills = pgTable(
  "purchase_bills",
  {
    id: id(),
    shopId: shopRef(),
    /** Made on the phone when the bill is started, so a double tap or a retry saves it once. */
    clientId: uuid().notNull(),
    /** Null when the shop did not say who it bought from. */
    supplierId: integer(),
    /** Shop-local calendar date; every line carries the same one. */
    billDate: date({ mode: "string" }).notNull(),
    note: text(),
    createdBy: integer()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique("purchase_bills_shop_id_id_key").on(t.shopId, t.id),
    uniqueIndex("purchase_bills_client_id_idx").on(t.shopId, t.clientId),
    foreignKey({
      name: "purchase_bills_supplier_fk",
      columns: [t.shopId, t.supplierId],
      foreignColumns: [suppliers.shopId, suppliers.id],
    }).onDelete("restrict"),
    index("purchase_bills_date_idx").on(t.shopId, t.billDate),
    index("purchase_bills_supplier_idx").on(t.supplierId),
  ]
).enableRLS();

export type Supplier = typeof suppliers.$inferSelect;
export type PurchaseBill = typeof purchaseBills.$inferSelect;
