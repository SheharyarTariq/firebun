import { sql } from "drizzle-orm";
import { boolean, check, index, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, quantity, updatedAt } from "./_columns";
import { BASE_UNITS, DISPLAY_UNITS } from "./_units";

/** Shelves of the common product list, in the order the picker shows them. */
export const PRODUCT_CATEGORIES = [
  "frozen",
  "meat",
  "dairy",
  "bread",
  "sauces",
  "spices",
  "grocery",
  "vegetables",
  "oil",
  "drinks",
  "packaging",
  "other",
] as const;
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

/**
 * The common product list: what shops buy, named once for the whole platform. A shop picks
 * from it when it adds stock, and `inventory_items.catalog_product_id` remembers which product
 * an item is, so "MACK FRIES" in one shop and "FRIES MACK" in another add up as one.
 *
 * This is the only business table without a `shop_id`. Shops read it (active rows only) and
 * never write it; every write is behind `requireSuperAdmin` (`server/catalog/service.ts`).
 */
export const catalogProducts = pgTable(
  "catalog_products",
  {
    id: id(),
    /** In capitals (`capsName`), like every other name of a thing. */
    name: text().notNull(),
    brand: text(),
    category: text({ enum: PRODUCT_CATEGORIES }).notNull(),
    /** Copied to a shop's item; fixed once an item is linked, or their quantities could not be added up. */
    baseUnit: text({ enum: BASE_UNITS }).notNull(),
    displayUnit: text({ enum: DISPLAY_UNITS }).notNull(),
    /** The usual pack, in base units. A shop may change its own copy. */
    packSize: quantity(),
    packLabel: text(),
    /** Hidden products keep their links but are no longer offered to shops. */
    isActive: boolean().notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("catalog_products_name_idx").on(t.name),
    index("catalog_products_category_idx").on(t.isActive, t.category, t.name),
    check(
      "catalog_products_category_check",
      sql`${t.category} in ('frozen', 'meat', 'dairy', 'bread', 'sauces', 'spices', 'grocery', 'vegetables', 'oil', 'drinks', 'packaging', 'other')`
    ),
    check("catalog_products_base_unit_check", sql`${t.baseUnit} in ('g', 'ml', 'pcs')`),
    check("catalog_products_display_unit_check", sql`${t.displayUnit} in ('kg', 'g', 'L', 'ml', 'pcs')`),
    check("catalog_products_pack_size_check", sql`${t.packSize} is null or ${t.packSize} > 0`),
  ]
).enableRLS();

export type CatalogProduct = typeof catalogProducts.$inferSelect;
