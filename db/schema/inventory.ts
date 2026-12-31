import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import {
  createdAt,
  id,
  money,
  quantity,
  timestampTz,
  unitCost,
  updatedAt,
} from "./_columns";
import { BASE_UNITS, DISPLAY_UNITS, ENTRY_UNITS } from "./_units";
import { catalogProducts } from "./catalog";
import { shopRef } from "./shops";
import { purchaseBills } from "./suppliers";
import { users } from "./users";

export const inventoryItems = pgTable(
  "inventory_items",
  {
    id: id(),
    shopId: shopRef(),
    name: text().notNull(),
    /** Unit every quantity is stored in. Immutable once the item has movements. */
    baseUnit: text({ enum: BASE_UNITS }).notNull(),
    /** Unit the owner prefers to see (kg for flour, pcs for buns). */
    displayUnit: text({ enum: DISPLAY_UNITS }).notNull(),
    /** Optional pack the item is bought in, in base units (packet of 50 pcs, 5 kg bag). */
    packSize: quantity(),
    /** "packet", "bag", "carton" — shown wherever quantities can be typed in packs. */
    packLabel: text(),
    /** Cached Σ stock_movements.quantity_delta; updated in the same transaction. */
    currentQty: quantity().notNull().default(0),
    /** null = owner has not set a limit; item is never flagged as "needed". */
    lowStockThreshold: quantity(),
    /** Moving-average cost per base unit; null until the first costed movement. */
    avgCost: unitCost(),
    isActive: boolean().notNull().default(true),
    /**
     * Which product of the common list this is; null for an item the shop typed itself and
     * nobody has matched yet. It only says "these are the same thing" across shops: the item's
     * own name, units, stock and cost never follow it.
     */
    catalogProductId: integer().references(() => catalogProducts.id, { onDelete: "set null" }),
    /** The super admin looked at this unmatched item and left it out of the common list. */
    catalogSkipped: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    /** Target of the two-column foreign keys from purchases, movements and recipes. */
    unique("inventory_items_shop_id_id_key").on(t.shopId, t.id),
    index("inventory_items_active_name_idx").on(t.shopId, t.isActive, t.name),
    /** One item per name in a shop. Names are stored in capitals (`capsName`), so this is case-blind. */
    uniqueIndex("inventory_items_shop_name_idx").on(t.shopId, t.name),
    index("inventory_items_catalog_idx").on(t.catalogProductId),
    check("inventory_items_base_unit_check", sql`${t.baseUnit} in ('g', 'ml', 'pcs')`),
    check(
      "inventory_items_display_unit_check",
      sql`${t.displayUnit} in ('kg', 'g', 'L', 'ml', 'pcs')`
    ),
    check(
      "inventory_items_threshold_check",
      sql`${t.lowStockThreshold} is null or ${t.lowStockThreshold} >= 0`
    ),
    check("inventory_items_pack_size_check", sql`${t.packSize} is null or ${t.packSize} > 0`),
  ]
).enableRLS();

export const inventoryPurchases = pgTable(
  "inventory_purchases",
  {
    id: id(),
    shopId: shopRef(),
    inventoryItemId: integer().notNull(),
    /** The bill it was entered on; null for purchases from before bills existed. */
    billId: integer(),
    /** What the owner typed: 5 kg, or 2 packs */
    enteredQty: quantity().notNull(),
    enteredUnit: text({ enum: ENTRY_UNITS }).notNull(),
    /** Snapshot of the item's pack size (base units) when entered in packs. */
    packSize: quantity(),
    /** Converted to the item's base unit: 5000 g */
    quantityBase: quantity().notNull(),
    unitCost: unitCost().notNull(),
    totalCost: money().notNull(),
    /** The supplier's name when it was bought — what reports and the CSV read, like an order line's snapshot. */
    supplier: text(),
    note: text(),
    /** Shop-local calendar date, for period reports. */
    purchaseDate: date({ mode: "string" }).notNull(),
    purchasedAt: timestampTz().notNull().defaultNow(),
    createdBy: integer()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    voidedAt: timestampTz(),
    voidedBy: integer().references(() => users.id),
    voidReason: text(),
  },
  (t) => [
    foreignKey({
      name: "inventory_purchases_item_fk",
      columns: [t.shopId, t.inventoryItemId],
      foreignColumns: [inventoryItems.shopId, inventoryItems.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "inventory_purchases_bill_fk",
      columns: [t.shopId, t.billId],
      foreignColumns: [purchaseBills.shopId, purchaseBills.id],
    }).onDelete("restrict"),
    index("inventory_purchases_date_idx").on(t.shopId, t.purchaseDate),
    index("inventory_purchases_bill_idx").on(t.billId),
    index("inventory_purchases_item_time_idx").on(t.inventoryItemId, t.purchasedAt),
    check("inventory_purchases_qty_check", sql`${t.quantityBase} > 0`),
    check("inventory_purchases_cost_check", sql`${t.totalCost} >= 0`),
  ]
).enableRLS();

export const STOCK_MOVEMENT_TYPES = [
  "opening",
  "purchase",
  "purchase_void",
  "sale",
  "sale_reversal",
  "adjustment",
  "wastage",
] as const;
export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];

export const MOVEMENT_REFERENCE_TYPES = ["order", "purchase", "manual"] as const;

/** The stock ledger. Every change to an item's quantity is a row here. */
export const stockMovements = pgTable(
  "stock_movements",
  {
    id: id(),
    shopId: shopRef(),
    inventoryItemId: integer().notNull(),
    type: text({ enum: STOCK_MOVEMENT_TYPES }).notNull(),
    /** Signed: purchases positive, sales negative. */
    quantityDelta: quantity().notNull(),
    /** Cost per base unit at the time (avg_cost for sales, paid price for purchases). */
    unitCost: unitCost(),
    referenceType: text({ enum: MOVEMENT_REFERENCE_TYPES }),
    referenceId: integer(),
    note: text(),
    createdBy: integer()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "stock_movements_item_fk",
      columns: [t.shopId, t.inventoryItemId],
      foreignColumns: [inventoryItems.shopId, inventoryItems.id],
    }).onDelete("restrict"),
    index("stock_movements_item_time_idx").on(t.inventoryItemId, t.createdAt),
    index("stock_movements_reference_idx").on(t.referenceType, t.referenceId),
    index("stock_movements_type_time_idx").on(t.type, t.createdAt),
    check("stock_movements_delta_nonzero_check", sql`${t.quantityDelta} <> 0`),
    check(
      "stock_movements_sign_check",
      sql`(${t.type} in ('opening', 'purchase', 'sale_reversal') and ${t.quantityDelta} > 0)
        or (${t.type} in ('sale', 'purchase_void', 'wastage') and ${t.quantityDelta} < 0)
        or (${t.type} = 'adjustment')`
    ),
  ]
).enableRLS();

export type InventoryItem = typeof inventoryItems.$inferSelect;
export type InventoryPurchase = typeof inventoryPurchases.$inferSelect;
export type StockMovement = typeof stockMovements.$inferSelect;
