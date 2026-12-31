import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  integer,
  jsonb,
  pgTable,
  text,
} from "drizzle-orm/pg-core";
import { money, updatedAt } from "./_columns";
import { shops } from "./shops";
import { users } from "./users";

/** One row per shop, keyed by the shop itself; created with the shop (`createShop`). */
export const settings = pgTable(
  "settings",
  {
    shopId: integer()
      .primaryKey()
      .references(() => shops.id, { onDelete: "restrict" }),
    shopName: text().notNull().default("Fire Bun"),
    phone: text(),
    phone2: text(),
    address: text(),
    /** Where the shop is, apart from the printed address: "LAHORE", "JOHAR TOWN". */
    city: text(),
    area: text(),

    defaultDeliveryCharge: money().notNull().default(50),
    /** 0 means staff cannot give discounts at all. */
    staffMaxDiscountPct: integer().notNull().default(10),
    staffCanAddExpenses: boolean().notNull().default(true),
    staffCancelWindowMinutes: integer().notNull().default(10),
    /** Orders before this hour (shop time) belong to the previous business day. */
    businessDayCutoffHour: integer().notNull().default(4),

    receiptHeaderLines: jsonb().$type<string[]>().notNull().default([]),
    receiptFooter: text().notNull().default("Thank you for choosing Fire Bun!"),
    charsPerLine: integer().notNull().default(32),
    printKitchenCopy: boolean().notNull().default(false),
    autoPrintOnPlace: boolean().notNull().default(true),

    updatedAt: updatedAt(),
    updatedBy: integer().references(() => users.id),
  },
  (t) => [
    check(
      "settings_cutoff_check",
      sql`${t.businessDayCutoffHour} between 0 and 12`
    ),
    check(
      "settings_staff_discount_check",
      sql`${t.staffMaxDiscountPct} between 0 and 100`
    ),
    check("settings_chars_check", sql`${t.charsPerLine} in (32, 42, 48)`),
  ]
).enableRLS();

export type Settings = typeof settings.$inferSelect;
