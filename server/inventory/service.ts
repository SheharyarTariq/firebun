import "server-only";
import { and, asc, count, eq, inArray, isNotNull, ne } from "drizzle-orm";
import { getDb, type DbOrTx } from "@/db";
import {
  inventoryItems,
  inventoryPurchases,
  recipes,
  stockMovements,
  type InventoryItem,
  type StockMovementType,
} from "@/db/schema";
import type { ShopId } from "@/server/auth/shop";
import { ServiceError } from "@/server/errors";
import {
  capsName,
  entryQtyToBase,
  isUnitCompatible,
  roundMoney,
  toIsoDate,
  type BaseUnit,
  type DisplayUnit,
  type EntryUnit,
} from "@/utils/helper";
import { config } from "@/config";

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1e3) / 1e3;
const round6 = (n: number) => Math.round((n + Number.EPSILON) * 1e6) / 1e6;

/** Moving average per base unit. A purchase into empty/negative stock resets the average. */
function nextAvgCost(
  oldQty: number,
  oldAvg: number | null,
  qty: number,
  cost: number
): number {
  if (oldQty <= 0 || oldAvg === null) return round6(cost);
  return round6((oldQty * oldAvg + qty * cost) / (oldQty + qty));
}

/** The shop's item, locked; another shop's id is "not found". */
async function lockItem(tx: DbOrTx, shopId: ShopId, id: number): Promise<InventoryItem> {
  const [item] = await tx
    .select()
    .from(inventoryItems)
    .where(and(eq(inventoryItems.id, id), eq(inventoryItems.shopId, shopId)))
    .for("update");
  if (!item) throw new ServiceError("Inventory item not found.");
  return item;
}

/** Typed quantity (kg / pcs / packs) → base units, as a field error when it cannot convert. */
function toBase(item: InventoryItem, qty: number, unit: EntryUnit, field: string): number {
  if (unit === "pack" && !item.packSize) {
    throw new ServiceError("This item has no pack size. Edit the item to add one.", {
      [field]: "No pack size",
    });
  }
  if (unit !== "pack" && !isUnitCompatible(unit, item.baseUnit)) {
    throw new ServiceError(`${unit} does not match this item's unit (${item.baseUnit}).`, {
      [field]: "Wrong unit",
    });
  }
  return round3(entryQtyToBase(item, qty, unit));
}

// ---------------------------------------------------------------------------
// Ledger
// ---------------------------------------------------------------------------

export interface MovementInput {
  shopId: ShopId;
  itemId: number;
  type: StockMovementType;
  /** Signed quantity in base units. */
  delta: number;
  /**
   * Cost per base unit at the time; required for purchase/opening to affect the average.
   * `"current"` snapshots the item's average cost (sales, wastage, adjustments).
   */
  unitCost: number | null | "current";
  referenceType?: "order" | "purchase" | "manual" | null;
  referenceId?: number | null;
  note?: string | null;
  createdBy: number;
}

/**
 * The only way stock changes. Inserts the ledger row, updates the cached quantity and,
 * for costed purchases/opening stock, the moving-average cost. Callers must run inside
 * a transaction; the item row is locked for the duration.
 */
export async function applyMovement(
  tx: DbOrTx,
  input: MovementInput
): Promise<{ item: InventoryItem; movementId: number }> {
  const delta = round3(input.delta);
  if (!Number.isFinite(delta) || delta === 0) {
    throw new ServiceError("Quantity must not be zero.");
  }

  const item = await lockItem(tx, input.shopId, input.itemId);
  const unitCost = input.unitCost === "current" ? item.avgCost : (input.unitCost ?? null);

  const affectsAverage =
    (input.type === "purchase" || input.type === "opening") && unitCost !== null;
  const avgCost = affectsAverage
    ? nextAvgCost(item.currentQty, item.avgCost, delta, unitCost as number)
    : item.avgCost;

  const [movement] = await tx
    .insert(stockMovements)
    .values({
      shopId: item.shopId,
      inventoryItemId: item.id,
      type: input.type,
      quantityDelta: delta,
      unitCost,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      note: input.note ?? null,
      createdBy: input.createdBy,
    })
    .returning({ id: stockMovements.id });

  const [updated] = await tx
    .update(inventoryItems)
    .set({
      currentQty: round3(item.currentQty + delta),
      avgCost,
      updatedAt: new Date(),
    })
    .where(eq(inventoryItems.id, item.id))
    .returning();

  return { item: updated, movementId: movement.id };
}

/**
 * Rebuilds current_qty and avg_cost from the ledger. Voided purchases and their void
 * rows are skipped as a pair (they net to zero and must not influence the average).
 */
export async function recomputeItem(
  tx: DbOrTx,
  shopId: ShopId,
  itemId: number
): Promise<InventoryItem> {
  await lockItem(tx, shopId, itemId);

  const [movements, voidedRows] = await Promise.all([
    tx
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.inventoryItemId, itemId))
      .orderBy(asc(stockMovements.createdAt), asc(stockMovements.id)),
    tx
      .select({ id: inventoryPurchases.id })
      .from(inventoryPurchases)
      .where(
        and(
          eq(inventoryPurchases.inventoryItemId, itemId),
          isNotNull(inventoryPurchases.voidedAt)
        )
      ),
  ]);
  const voided = new Set(voidedRows.map((r) => r.id));

  let qty = 0;
  let avg: number | null = null;
  for (const m of movements) {
    if (m.type === "purchase_void") continue;
    if (m.type === "purchase" && m.referenceId !== null && voided.has(m.referenceId)) continue;

    if ((m.type === "purchase" || m.type === "opening") && m.unitCost !== null) {
      avg = nextAvgCost(qty, avg, m.quantityDelta, m.unitCost);
    }
    qty = round3(qty + m.quantityDelta);
  }

  const [updated] = await tx
    .update(inventoryItems)
    .set({ currentQty: qty, avgCost: avg, updatedAt: new Date() })
    .where(eq(inventoryItems.id, itemId))
    .returning();
  return updated;
}

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------

export interface ItemInput {
  name: string;
  baseUnit: BaseUnit;
  displayUnit: DisplayUnit;
  lowStockThreshold?: number | null;
  /** Pack size in base units (packet of 50 pcs → 50) and its name. */
  packSize?: number | null;
  packLabel?: string | null;
  isActive?: boolean;
}

function normaliseItem(input: ItemInput) {
  if (!isUnitCompatible(input.displayUnit, input.baseUnit)) {
    throw new ServiceError("Display unit does not match the base unit.", {
      displayUnit: "Wrong unit",
    });
  }
  const packSize =
    input.packSize === null || input.packSize === undefined || input.packSize <= 0
      ? null
      : round3(input.packSize);
  return {
    name: capsName(input.name),
    baseUnit: input.baseUnit,
    displayUnit: input.displayUnit,
    lowStockThreshold:
      input.lowStockThreshold === null || input.lowStockThreshold === undefined
        ? null
        : round3(input.lowStockThreshold),
    packSize,
    packLabel: packSize === null ? null : input.packLabel?.trim() || null,
  };
}

/** Bulk edit of low-stock limits (base units); items not listed are left alone. */
export async function setLowStockLimits(
  shopId: ShopId,
  limits: { id: number; lowStockThreshold: number | null }[]
): Promise<void> {
  await getDb().transaction(async (tx) => {
    for (const { id, lowStockThreshold } of limits) {
      await tx
        .update(inventoryItems)
        .set({ lowStockThreshold: lowStockThreshold === null ? null : round3(lowStockThreshold), updatedAt: new Date() })
        .where(and(eq(inventoryItems.id, id), eq(inventoryItems.shopId, shopId)));
    }
  });
}

/**
 * One stock item per name in a shop: "nuggets" and "NUGGETS" are the same shelf, so a second
 * one is refused instead of splitting its stock and purchases in two. Archived items count —
 * the answer then is to turn the old one back on, which keeps its history.
 */
async function assertItemNameFree(db: DbOrTx, shopId: ShopId, name: string, exceptId?: number) {
  if (!name) throw new ServiceError("Give the item a name.", { name: "Required" });
  const [dup] = await db
    .select({ isActive: inventoryItems.isActive })
    .from(inventoryItems)
    .where(
      and(
        eq(inventoryItems.shopId, shopId),
        eq(inventoryItems.name, name),
        exceptId ? ne(inventoryItems.id, exceptId) : undefined
      )
    );
  if (!dup) return;
  throw new ServiceError(
    dup.isActive
      ? `There is already an item called ${name}.`
      : `${name} already exists under Archived. Open it there and turn "In use" back on.`,
    { name: dup.isActive ? `${name} is already in your list` : `${name} is archived — turn it back on instead` }
  );
}

export async function createItem(shopId: ShopId, input: ItemInput): Promise<InventoryItem> {
  const db = getDb();
  const values = normaliseItem(input);
  await assertItemNameFree(db, shopId, values.name);
  const [item] = await db
    .insert(inventoryItems)
    .values({ ...values, shopId })
    .returning();
  return item;
}

export async function updateItem(
  shopId: ShopId,
  id: number,
  input: ItemInput
): Promise<InventoryItem> {
  return getDb().transaction(async (tx) => {
    const item = await lockItem(tx, shopId, id);
    await assertItemNameFree(tx, shopId, capsName(input.name), id);

    if (input.baseUnit !== item.baseUnit) {
      const [{ n }] = await tx
        .select({ n: count() })
        .from(stockMovements)
        .where(eq(stockMovements.inventoryItemId, id));
      if (n > 0) {
        throw new ServiceError("The unit cannot change once the item has stock movements.", {
          baseUnit: "Locked",
        });
      }
    }

    // Archiving takes the item off the lists and out of the ingredient picker, but it does
    // nothing to recipes that already name it — and a sale deducts from the recipe, never
    // checking this flag. An archived-but-cooked ingredient therefore drains invisibly:
    // its low-stock and negative-stock alerts only count active items. So archiving waits
    // until the recipes are clear, the same clearance a delete already asks for.
    if (input.isActive === false && item.isActive) {
      const [{ n: recipeUses }] = await tx
        .select({ n: count() })
        .from(recipes)
        .where(eq(recipes.inventoryItemId, id));
      if (recipeUses > 0) {
        throw new ServiceError(
          `${item.name} is used in ${recipeUses} recipe${recipeUses === 1 ? "" : "s"}. Remove it from ${recipeUses === 1 ? "that recipe" : "them"} before archiving it, or its sales will keep deducting stock.`,
          { isActive: "Used in recipes" }
        );
      }
    }

    const [updated] = await tx
      .update(inventoryItems)
      .set({
        ...normaliseItem(input),
        isActive: input.isActive ?? item.isActive,
        updatedAt: new Date(),
      })
      .where(eq(inventoryItems.id, id))
      .returning();
    return updated;
  });
}

// ---------------------------------------------------------------------------
// Purchases
// ---------------------------------------------------------------------------

export interface PurchaseInput {
  itemId: number;
  enteredQty: number;
  enteredUnit: EntryUnit;
  /** "unit" = price per entered unit (Rs 600 / kg, Rs 1,500 / packet), "total" = whole bill. */
  priceMode: "unit" | "total";
  price: number;
  supplier?: string | null;
  note?: string | null;
  /** yyyy-mm-dd in shop time. */
  purchaseDate: string;
}

function purchaseTimestamp(purchaseDate: string): Date {
  const today = toIsoDate();
  if (purchaseDate > today) {
    throw new ServiceError("Purchase date cannot be in the future.", {
      purchaseDate: "In the future",
    });
  }
  if (purchaseDate === today) return new Date();
  // Midday in shop time keeps the calendar date stable regardless of server timezone.
  const offset = config.timeZone === "Asia/Karachi" ? "+05:00" : "Z";
  return new Date(`${purchaseDate}T12:00:00${offset}`);
}

export async function recordPurchase(
  shopId: ShopId,
  input: PurchaseInput,
  actorId: number
): Promise<{ purchaseId: number; item: InventoryItem }> {
  return getDb().transaction(async (tx) => {
    const item = await lockItem(tx, shopId, input.itemId);
    const qtyBase = toBase(item, input.enteredQty, input.enteredUnit, "enteredUnit");
    const totalCost = roundMoney(
      input.priceMode === "unit" ? input.enteredQty * input.price : input.price
    );
    const unitCost = round6(totalCost / qtyBase);
    const purchasedAt = purchaseTimestamp(input.purchaseDate);
    const supplier = input.supplier ? capsName(input.supplier) || null : null;

    const [purchase] = await tx
      .insert(inventoryPurchases)
      .values({
        shopId,
        inventoryItemId: item.id,
        enteredQty: round3(input.enteredQty),
        enteredUnit: input.enteredUnit,
        packSize: input.enteredUnit === "pack" ? item.packSize : null,
        quantityBase: qtyBase,
        unitCost,
        totalCost,
        supplier,
        note: input.note?.trim() || null,
        purchaseDate: input.purchaseDate,
        purchasedAt,
        createdBy: actorId,
      })
      .returning({ id: inventoryPurchases.id });

    const { item: updated } = await applyMovement(tx, {
      shopId,
      itemId: item.id,
      type: "purchase",
      delta: qtyBase,
      unitCost,
      referenceType: "purchase",
      referenceId: purchase.id,
      note: supplier ? `Purchase — ${supplier}` : "Purchase",
      createdBy: actorId,
    });

    return { purchaseId: purchase.id, item: updated };
  });
}

/**
 * Deletes a purchase and its ledger rows, then rebuilds the item's stock and average cost
 * from what is left — as if the purchase had never been typed in.
 */
export async function deletePurchase(shopId: ShopId, purchaseId: number): Promise<InventoryItem> {
  return getDb().transaction(async (tx) => {
    const [purchase] = await tx
      .select({ id: inventoryPurchases.id, inventoryItemId: inventoryPurchases.inventoryItemId })
      .from(inventoryPurchases)
      .where(and(eq(inventoryPurchases.id, purchaseId), eq(inventoryPurchases.shopId, shopId)))
      .for("update");
    if (!purchase) throw new ServiceError("Purchase not found.");

    await tx
      .delete(stockMovements)
      .where(
        and(
          eq(stockMovements.shopId, shopId),
          eq(stockMovements.referenceType, "purchase"),
          eq(stockMovements.referenceId, purchaseId)
        )
      );
    await tx
      .delete(inventoryPurchases)
      .where(and(eq(inventoryPurchases.id, purchaseId), eq(inventoryPurchases.shopId, shopId)));
    return recomputeItem(tx, shopId, purchase.inventoryItemId);
  });
}

/** Ledger rows the admin may delete by hand; sales and purchases are undone through their record. */
const DELETABLE_MOVEMENTS: StockMovementType[] = ["opening", "adjustment", "wastage"];

export async function deleteMovement(shopId: ShopId, movementId: number): Promise<InventoryItem> {
  return getDb().transaction(async (tx) => {
    const [movement] = await tx
      .select()
      .from(stockMovements)
      .where(and(eq(stockMovements.id, movementId), eq(stockMovements.shopId, shopId)))
      .for("update");
    if (!movement) throw new ServiceError("Ledger entry not found.");
    if (!DELETABLE_MOVEMENTS.includes(movement.type)) {
      throw new ServiceError(
        movement.type === "sale" || movement.type === "sale_reversal"
          ? "This entry comes from an order. Cancel or delete the order instead."
          : "This entry comes from a purchase. Delete the purchase instead."
      );
    }
    await tx
      .delete(stockMovements)
      .where(and(eq(stockMovements.id, movementId), eq(stockMovements.shopId, shopId)));
    return recomputeItem(tx, shopId, movement.inventoryItemId);
  });
}

/**
 * Removes an item together with its purchases and ledger. Refused when a recipe still uses
 * it or when orders have consumed it (that history would lose its ingredient cost) — the
 * owner archives those instead.
 */
export async function deleteInventoryItem(shopId: ShopId, id: number): Promise<void> {
  await getDb().transaction(async (tx) => {
    // Found in this shop and locked; every row below that points at it is in this shop too.
    const item = await lockItem(tx, shopId, id);
    const [[{ n: recipeUses }], [{ n: soldRows }]] = await Promise.all([
      tx.select({ n: count() }).from(recipes).where(eq(recipes.inventoryItemId, id)),
      tx
        .select({ n: count() })
        .from(stockMovements)
        .where(and(eq(stockMovements.inventoryItemId, id), inArray(stockMovements.type, ["sale", "sale_reversal"]))),
    ]);
    if (recipeUses > 0) {
      throw new ServiceError(
        // Not "or archive it": archiving waits for the same clearance, so recipes come first either way.
        `${item.name} is used in ${recipeUses} recipe${recipeUses === 1 ? "" : "s"}. Remove it from ${recipeUses === 1 ? "that recipe" : "them"} first.`
      );
    }
    if (soldRows > 0) {
      throw new ServiceError(`${item.name} has been used in orders, so its history must stay. Archive it instead.`);
    }
    await tx.delete(stockMovements).where(eq(stockMovements.inventoryItemId, id));
    await tx.delete(inventoryPurchases).where(eq(inventoryPurchases.inventoryItemId, id));
    await tx.delete(inventoryItems).where(eq(inventoryItems.id, id));
  });
}

// ---------------------------------------------------------------------------
// Counts and wastage
// ---------------------------------------------------------------------------

export interface StockCountInput {
  countedQty: number;
  unit: EntryUnit;
  reason: string;
}

export async function setStockCount(
  shopId: ShopId,
  itemId: number,
  input: StockCountInput,
  actorId: number
): Promise<{ item: InventoryItem; delta: number }> {
  return getDb().transaction(async (tx) => {
    const item = await lockItem(tx, shopId, itemId);
    const countedBase = toBase(item, input.countedQty, input.unit, "unit");
    const delta = round3(countedBase - item.currentQty);
    if (delta === 0) {
      throw new ServiceError("The counted quantity equals the current stock — nothing to adjust.", {
        countedQty: "Same as current stock",
      });
    }
    const { item: updated } = await applyMovement(tx, {
      shopId,
      itemId,
      type: "adjustment",
      delta,
      unitCost: item.avgCost,
      referenceType: "manual",
      note: `Stock count — ${input.reason.trim()}`,
      createdBy: actorId,
    });
    return { item: updated, delta };
  });
}

export interface WastageInput {
  qty: number;
  unit: EntryUnit;
  reason: string;
}

export async function recordWastage(
  shopId: ShopId,
  itemId: number,
  input: WastageInput,
  actorId: number
): Promise<InventoryItem> {
  return getDb().transaction(async (tx) => {
    const item = await lockItem(tx, shopId, itemId);
    const qtyBase = toBase(item, input.qty, input.unit, "unit");
    const { item: updated } = await applyMovement(tx, {
      shopId,
      itemId,
      type: "wastage",
      delta: -qtyBase,
      unitCost: item.avgCost,
      referenceType: "manual",
      note: `Wastage — ${input.reason.trim()}`,
      createdBy: actorId,
    });
    return updated;
  });
}
