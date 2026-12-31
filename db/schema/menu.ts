import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createdAt, id, money, quantity, updatedAt } from "./_columns";
import { inventoryItems } from "./inventory";
import { shopRef } from "./shops";

/**
 * Every menu table carries `shop_id`, and each link to a parent is a two-column foreign key
 * `(shop_id, parent_id) → parent (shop_id, id)`: a size, recipe line or deal option can only
 * point at rows of its own shop. `unique (shop_id, id)` on each parent is what those keys
 * reference.
 */
export const menuCategories = pgTable(
  "menu_categories",
  {
    id: id(),
    shopId: shopRef(),
    name: text().notNull(),
    sortOrder: integer().notNull().default(0),
    isActive: boolean().notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    unique("menu_categories_shop_id_id_key").on(t.shopId, t.id),
    index("menu_categories_shop_sort_idx").on(t.shopId, t.sortOrder),
    /** One category per name in a shop; names are stored in capitals, so this is case-blind. */
    uniqueIndex("menu_categories_shop_name_idx").on(t.shopId, t.name),
  ]
).enableRLS();

export const MENU_ITEM_KINDS = ["single", "deal"] as const;
export type MenuItemKind = (typeof MENU_ITEM_KINDS)[number];

export const menuItems = pgTable(
  "menu_items",
  {
    id: id(),
    shopId: shopRef(),
    categoryId: integer().notNull(),
    name: text().notNull(),
    kind: text({ enum: MENU_ITEM_KINDS }).notNull().default("single"),
    /** For the future public landing page. */
    slug: text(),
    description: text(),
    imageUrl: text(),
    /** Sold-out toggle; staff may flip it. Independent of stock levels. */
    isAvailable: boolean().notNull().default(true),
    showOnPublicMenu: boolean().notNull().default(true),
    sortOrder: integer().notNull().default(0),
    isActive: boolean().notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({
      name: "menu_items_category_fk",
      columns: [t.shopId, t.categoryId],
      foreignColumns: [menuCategories.shopId, menuCategories.id],
    }).onDelete("restrict"),
    unique("menu_items_shop_id_id_key").on(t.shopId, t.id),
    uniqueIndex("menu_items_slug_idx")
      .on(t.shopId, t.slug)
      .where(sql`${t.slug} is not null`),
    index("menu_items_category_sort_idx").on(t.categoryId, t.sortOrder),
    /** One item or deal per name in a shop, hidden ones included; names are in capitals. */
    uniqueIndex("menu_items_shop_name_idx").on(t.shopId, t.name),
    check("menu_items_kind_check", sql`${t.kind} in ('single', 'deal')`),
  ]
).enableRLS();

/**
 * Every item has at least one variant (`DEFAULT_SIZE`, "REGULAR", for single-price items,
 * S/M/L/XL for pizzas). The price and the recipe live on the variant.
 */
export const menuItemVariants = pgTable(
  "menu_item_variants",
  {
    id: id(),
    shopId: shopRef(),
    menuItemId: integer().notNull(),
    name: text().notNull().default("REGULAR"),
    price: money().notNull(),
    sortOrder: integer().notNull().default(0),
    isActive: boolean().notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "menu_item_variants_item_fk",
      columns: [t.shopId, t.menuItemId],
      foreignColumns: [menuItems.shopId, menuItems.id],
    }).onDelete("restrict"),
    unique("menu_item_variants_shop_id_id_key").on(t.shopId, t.id),
    uniqueIndex("menu_item_variants_item_name_idx").on(t.menuItemId, t.name),
    check("menu_item_variants_price_check", sql`${t.price} >= 0`),
  ]
).enableRLS();

/** Bill of materials: how much of each inventory item one unit of a variant consumes. */
export const recipes = pgTable(
  "recipes",
  {
    id: id(),
    shopId: shopRef(),
    variantId: integer().notNull(),
    inventoryItemId: integer().notNull(),
    /** In the inventory item's base unit. */
    quantity: quantity().notNull(),
  },
  (t) => [
    foreignKey({
      name: "recipes_variant_fk",
      columns: [t.shopId, t.variantId],
      foreignColumns: [menuItemVariants.shopId, menuItemVariants.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "recipes_inventory_item_fk",
      columns: [t.shopId, t.inventoryItemId],
      foreignColumns: [inventoryItems.shopId, inventoryItems.id],
    }).onDelete("restrict"),
    uniqueIndex("recipes_variant_item_idx").on(t.variantId, t.inventoryItemId),
    check("recipes_quantity_check", sql`${t.quantity} > 0`),
  ]
).enableRLS();

/**
 * A deal is a menu item of kind "deal" whose variant owns slots. Each slot is
 * "N × <label>" and lists the variants the customer may choose from. A fixed
 * component is a slot with exactly one option.
 */
export const dealSlots = pgTable(
  "deal_slots",
  {
    id: id(),
    shopId: shopRef(),
    dealVariantId: integer().notNull(),
    label: text().notNull(),
    quantity: integer().notNull().default(1),
    sortOrder: integer().notNull().default(0),
  },
  (t) => [
    foreignKey({
      name: "deal_slots_deal_variant_fk",
      columns: [t.shopId, t.dealVariantId],
      foreignColumns: [menuItemVariants.shopId, menuItemVariants.id],
    }).onDelete("cascade"),
    unique("deal_slots_shop_id_id_key").on(t.shopId, t.id),
    index("deal_slots_deal_idx").on(t.dealVariantId, t.sortOrder),
    check("deal_slots_quantity_check", sql`${t.quantity} > 0`),
  ]
).enableRLS();

export const dealSlotOptions = pgTable(
  "deal_slot_options",
  {
    id: id(),
    shopId: shopRef(),
    slotId: integer().notNull(),
    variantId: integer().notNull(),
  },
  (t) => [
    foreignKey({
      name: "deal_slot_options_slot_fk",
      columns: [t.shopId, t.slotId],
      foreignColumns: [dealSlots.shopId, dealSlots.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "deal_slot_options_variant_fk",
      columns: [t.shopId, t.variantId],
      foreignColumns: [menuItemVariants.shopId, menuItemVariants.id],
    }).onDelete("restrict"),
    uniqueIndex("deal_slot_options_slot_variant_idx").on(t.slotId, t.variantId),
  ]
).enableRLS();

export type MenuCategory = typeof menuCategories.$inferSelect;
export type MenuItem = typeof menuItems.$inferSelect;
export type MenuItemVariant = typeof menuItemVariants.$inferSelect;
export type Recipe = typeof recipes.$inferSelect;
export type DealSlot = typeof dealSlots.$inferSelect;
export type DealSlotOption = typeof dealSlotOptions.$inferSelect;
