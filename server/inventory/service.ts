import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, count, eq, inArray, isNotNull, ne, notExists, sql } from "drizzle-orm";
import { getDb, type DbOrTx } from "@/db";
import {
  inventoryItems,
  inventoryPurchases,
  purchaseBills,
  recipes,
  stockMovements,
  suppliers,
  type InventoryItem,
  type StockMovementType,
} from "@/db/schema";
import type { ShopId } from "@/server/auth/shop";
import { findProductByName } from "@/server/catalog/service";
import { ServiceError } from "@/server/errors";
import {
  capsName,
  entryQtyToBase,
  formatMoney,
  isPhoneLike,
  isUnitCompatible,
  normalisePhone,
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
  const values = normaliseItem(input);
  return getDb().transaction(async (tx) => {
    // Typed by hand but already in the common list under this very name: the same thing.
    const catalogProductId = await findProductByName(tx, values.name, values.baseUnit);
    await assertItemNameFree(tx, shopId, values.name);
    const [item] = await tx.insert(inventoryItems).values({ ...values, shopId, catalogProductId }).returning();
    return item;
  });
}

export async function updateItem(
  shopId: ShopId,
  id: number,
  input: ItemInput
): Promise<InventoryItem> {
  return getDb().transaction(async (tx) => {
    // Product before item, the order the super admin's matching locks them in too.
    const productId = await findProductByName(tx, capsName(input.name), input.baseUnit);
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

    const values = normaliseItem(input);
    // A match survives a rename (the shop's own name for the same thing), but not a new unit:
    // the item could no longer be added up with the product.
    const keepsMatch = item.catalogProductId !== null && values.baseUnit === item.baseUnit;
    const [updated] = await tx
      .update(inventoryItems)
      .set({
        ...values,
        catalogProductId: keepsMatch ? item.catalogProductId : productId,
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

interface PurchaseLine {
  itemId: number;
  enteredQty: number;
  enteredUnit: EntryUnit;
  totalCost: number;
  note?: string | null;
}

/** The bill a line belongs to, as every line of it needs it. */
interface BillHead {
  billId: number;
  supplier: string | null;
  purchaseDate: string;
  purchasedAt: Date;
}

/**
 * One purchase line: the row, its ledger entry and the new average cost. A bill is this for
 * every line, and the single-item form is a bill of one, so the two cannot drift apart.
 * `field` prefixes the unit's name in an error ("lines[2].enteredUnit").
 */
async function insertPurchaseLine(
  tx: DbOrTx,
  shopId: ShopId,
  head: BillHead,
  line: PurchaseLine,
  actorId: number,
  field = ""
): Promise<{ purchaseId: number; item: InventoryItem }> {
  const item = await lockItem(tx, shopId, line.itemId);
  const qtyBase = toBase(item, line.enteredQty, line.enteredUnit, `${field}enteredUnit`);
  // 0.0001 kg passes "more than 0" and then rounds away to nothing.
  if (!(qtyBase > 0)) {
    throw new ServiceError(`The quantity of ${item.name} is too small.`, { [`${field}enteredQty`]: "Too small" });
  }
  const totalCost = roundMoney(line.totalCost);
  const unitCost = round6(totalCost / qtyBase);

  const [purchase] = await tx
    .insert(inventoryPurchases)
    .values({
      shopId,
      billId: head.billId,
      inventoryItemId: item.id,
      enteredQty: round3(line.enteredQty),
      enteredUnit: line.enteredUnit,
      packSize: line.enteredUnit === "pack" ? item.packSize : null,
      quantityBase: qtyBase,
      unitCost,
      totalCost,
      supplier: head.supplier,
      note: line.note?.trim() || null,
      purchaseDate: head.purchaseDate,
      purchasedAt: head.purchasedAt,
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
    note: head.supplier ? `Purchase — ${head.supplier}` : "Purchase",
    createdBy: actorId,
  });

  return { purchaseId: purchase.id, item: updated };
}

/**
 * The shop's supplier of this name, added when it is new. A hidden one is turned back on:
 * the shop is buying from it again.
 */
async function supplierByName(tx: DbOrTx, shopId: ShopId, typed: string | null | undefined) {
  const name = capsName(typed ?? "");
  if (!name) return null;
  const [row] = await tx
    .insert(suppliers)
    .values({ shopId, name })
    .onConflictDoUpdate({ target: [suppliers.shopId, suppliers.name], set: { isActive: true } })
    .returning();
  return row;
}

export async function recordPurchase(
  shopId: ShopId,
  input: PurchaseInput,
  actorId: number
): Promise<{ purchaseId: number; item: InventoryItem }> {
  const purchasedAt = purchaseTimestamp(input.purchaseDate);
  return getDb().transaction(async (tx) => {
    const supplier = await supplierByName(tx, shopId, input.supplier);
    const [bill] = await tx
      .insert(purchaseBills)
      .values({
        shopId,
        clientId: randomUUID(),
        supplierId: supplier?.id ?? null,
        billDate: input.purchaseDate,
        createdBy: actorId,
      })
      .returning({ id: purchaseBills.id });
    return insertPurchaseLine(
      tx,
      shopId,
      { billId: bill.id, supplier: supplier?.name ?? null, purchaseDate: input.purchaseDate, purchasedAt },
      { ...input, totalCost: input.priceMode === "unit" ? input.enteredQty * input.price : input.price },
      actorId
    );
  });
}

export interface BillInput {
  /** Made when the bill is started on the phone; sending it again returns the saved bill. */
  clientId: string;
  /** A name: picked from the shop's suppliers or new. Empty when the shop did not say. */
  supplier?: string | null;
  /** yyyy-mm-dd in shop time. */
  billDate: string;
  note?: string | null;
  lines: PurchaseLine[];
}

export interface BillResult {
  billId: number;
  lines: number;
  total: number;
  /** true when this bill had already been saved (double tap / retry). */
  duplicate: boolean;
}

/** The same lines in any order, compared the way they are stored. */
function sameLines(saved: PurchaseLine[], sent: PurchaseLine[]): boolean {
  const key = (l: PurchaseLine) => [l.itemId, round3(l.enteredQty), l.enteredUnit, roundMoney(l.totalCost)].join("|");
  return saved.map(key).sort().join("\n") === sent.map(key).sort().join("\n");
}

/**
 * Saves a whole bill or none of it. Items are locked in id order, the same order sales lock
 * them (`deductIngredients`), so a bill and an order cannot wait for each other forever.
 */
export async function recordBill(shopId: ShopId, input: BillInput, actorId: number): Promise<BillResult> {
  if (input.lines.length === 0) throw new ServiceError("Add at least one item to the bill.");
  const purchasedAt = purchaseTimestamp(input.billDate);

  return getDb().transaction(async (tx) => {
    const supplier = await supplierByName(tx, shopId, input.supplier);
    const [bill] = await tx
      .insert(purchaseBills)
      .values({
        shopId,
        clientId: input.clientId,
        supplierId: supplier?.id ?? null,
        billDate: input.billDate,
        note: input.note?.trim() || null,
        createdBy: actorId,
      })
      // A second copy waits here for the first to finish, then finds its row.
      .onConflictDoNothing({ target: [purchaseBills.shopId, purchaseBills.clientId] })
      .returning({ id: purchaseBills.id });

    if (!bill) {
      const [saved] = await tx
        .select({
          id: purchaseBills.id,
          billDate: purchaseBills.billDate,
          note: purchaseBills.note,
          supplierId: purchaseBills.supplierId,
        })
        .from(purchaseBills)
        .where(and(eq(purchaseBills.shopId, shopId), eq(purchaseBills.clientId, input.clientId)));
      if (!saved) throw new ServiceError("Could not save the bill. Please try again.");
      const savedLines = await tx
        .select({
          itemId: inventoryPurchases.inventoryItemId,
          enteredQty: inventoryPurchases.enteredQty,
          enteredUnit: inventoryPurchases.enteredUnit,
          totalCost: inventoryPurchases.totalCost,
        })
        .from(inventoryPurchases)
        .where(and(eq(inventoryPurchases.billId, saved.id), eq(inventoryPurchases.shopId, shopId)));
      const total = roundMoney(savedLines.reduce((n, l) => n + l.totalCost, 0));
      // The reply to the first save was lost and the bill was changed since. Saying "already
      // saved" would throw the change away.
      const same =
        saved.billDate === input.billDate &&
        saved.supplierId === (supplier?.id ?? null) &&
        (saved.note ?? "") === (input.note?.trim() ?? "") &&
        sameLines(savedLines, input.lines);
      if (!same) {
        throw new ServiceError(
          `An earlier version of this bill was already saved (${savedLines.length} item${savedLines.length === 1 ? "" : "s"}, ${formatMoney(total)}). Delete that one under Stock bills, then save this one again.`
        );
      }
      return { billId: saved.id, lines: savedLines.length, total, duplicate: true };
    }

    const head: BillHead = { billId: bill.id, supplier: supplier?.name ?? null, purchaseDate: input.billDate, purchasedAt };
    const inLockOrder = input.lines.map((line, index) => ({ line, index })).sort((a, b) => a.line.itemId - b.line.itemId || a.index - b.index);
    for (const { line, index } of inLockOrder) {
      await insertPurchaseLine(tx, shopId, head, line, actorId, `lines[${index}].`);
    }
    return {
      billId: bill.id,
      lines: input.lines.length,
      total: roundMoney(input.lines.reduce((n, l) => n + roundMoney(l.totalCost), 0)),
      duplicate: false,
    };
  });
}

/** A bill with nothing left on it is not a bill. Voided lines still count: they are its record. */
async function deleteEmptyBills(tx: DbOrTx, shopId: ShopId, billIds: (number | null)[]): Promise<void> {
  const ids = [...new Set(billIds)].filter((id): id is number => id !== null);
  if (ids.length === 0) return;
  await tx.delete(purchaseBills).where(
    and(
      eq(purchaseBills.shopId, shopId),
      inArray(purchaseBills.id, ids),
      notExists(tx.select({ one: sql`1` }).from(inventoryPurchases).where(eq(inventoryPurchases.billId, purchaseBills.id)))
    )
  );
}

/**
 * Deletes a bill with every purchase on it, then rebuilds each item's stock and average cost
 * from what is left — as if the bill had never been typed in.
 */
export async function deleteBill(shopId: ShopId, billId: number): Promise<{ lines: number }> {
  return getDb().transaction(async (tx) => {
    const [bill] = await tx
      .select({ id: purchaseBills.id })
      .from(purchaseBills)
      .where(and(eq(purchaseBills.id, billId), eq(purchaseBills.shopId, shopId)))
      .for("update");
    if (!bill) throw new ServiceError("Bill not found.");

    const lines = await tx
      .select({ id: inventoryPurchases.id, itemId: inventoryPurchases.inventoryItemId })
      .from(inventoryPurchases)
      .where(and(eq(inventoryPurchases.billId, billId), eq(inventoryPurchases.shopId, shopId)));
    const itemIds = [...new Set(lines.map((l) => l.itemId))].sort((a, b) => a - b);
    // Locked before their ledger rows go, so a sale in between cannot be computed from both.
    for (const itemId of itemIds) await lockItem(tx, shopId, itemId);

    if (lines.length > 0) {
      const ids = lines.map((l) => l.id);
      await tx
        .delete(stockMovements)
        .where(
          and(
            eq(stockMovements.shopId, shopId),
            eq(stockMovements.referenceType, "purchase"),
            inArray(stockMovements.referenceId, ids)
          )
        );
      await tx
        .delete(inventoryPurchases)
        .where(and(inArray(inventoryPurchases.id, ids), eq(inventoryPurchases.shopId, shopId)));
    }
    await tx.delete(purchaseBills).where(and(eq(purchaseBills.id, billId), eq(purchaseBills.shopId, shopId)));
    for (const itemId of itemIds) await recomputeItem(tx, shopId, itemId);
    return { lines: lines.length };
  });
}

/**
 * Deletes a purchase and its ledger rows, then rebuilds the item's stock and average cost
 * from what is left — as if the purchase had never been typed in.
 */
export async function deletePurchase(shopId: ShopId, purchaseId: number): Promise<InventoryItem> {
  return getDb().transaction(async (tx) => {
    const mine = and(eq(inventoryPurchases.id, purchaseId), eq(inventoryPurchases.shopId, shopId));
    const [found] = await tx.select({ billId: inventoryPurchases.billId }).from(inventoryPurchases).where(mine);
    // The bill before its line, as in `deleteBill`: two people deleting the last two lines then
    // take turns, and the second one sees that the bill is empty.
    if (found?.billId) {
      await tx.select({ id: purchaseBills.id }).from(purchaseBills).where(eq(purchaseBills.id, found.billId)).for("update");
    }
    const [purchase] = await tx
      .select({
        id: inventoryPurchases.id,
        inventoryItemId: inventoryPurchases.inventoryItemId,
        billId: inventoryPurchases.billId,
      })
      .from(inventoryPurchases)
      .where(mine)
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
    await deleteEmptyBills(tx, shopId, [purchase.billId]);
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
    const gone = await tx
      .delete(inventoryPurchases)
      .where(eq(inventoryPurchases.inventoryItemId, id))
      .returning({ billId: inventoryPurchases.billId });
    await deleteEmptyBills(tx, shopId, gone.map((p) => p.billId));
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

// ---------------------------------------------------------------------------
// Suppliers
// ---------------------------------------------------------------------------

export interface SupplierInput {
  name: string;
  phone?: string | null;
  isActive?: boolean;
}

function normaliseSupplier(input: SupplierInput) {
  const name = capsName(input.name);
  if (!name) throw new ServiceError("Give the supplier a name.", { name: "Required" });
  const phone = input.phone?.trim() ? normalisePhone(input.phone) : null;
  if (phone !== null && !isPhoneLike(phone)) {
    throw new ServiceError("That does not look like a phone number.", { phone: "Check the number" });
  }
  return { name, phone };
}

async function assertSupplierNameFree(db: DbOrTx, shopId: ShopId, name: string, exceptId?: number) {
  const [dup] = await db
    .select({ isActive: suppliers.isActive })
    .from(suppliers)
    .where(and(eq(suppliers.shopId, shopId), eq(suppliers.name, name), exceptId ? ne(suppliers.id, exceptId) : undefined));
  if (!dup) return;
  throw new ServiceError(
    dup.isActive ? `${name} is already in your suppliers.` : `${name} is in your suppliers but hidden. Turn it back on instead.`,
    { name: dup.isActive ? "Already in your list" : "Hidden — turn it back on" }
  );
}

export async function createSupplier(shopId: ShopId, input: SupplierInput): Promise<{ id: number }> {
  const values = normaliseSupplier(input);
  const db = getDb();
  await assertSupplierNameFree(db, shopId, values.name);
  const [row] = await db.insert(suppliers).values({ ...values, shopId }).returning({ id: suppliers.id });
  return row;
}

/** Earlier bills keep the name they were saved with, like an order keeps its item names. */
export async function updateSupplier(shopId: ShopId, id: number, input: SupplierInput): Promise<void> {
  const values = normaliseSupplier(input);
  const db = getDb();
  await assertSupplierNameFree(db, shopId, values.name, id);
  const [row] = await db
    .update(suppliers)
    .set({ ...values, ...(input.isActive !== undefined && { isActive: input.isActive }), updatedAt: new Date() })
    .where(and(eq(suppliers.id, id), eq(suppliers.shopId, shopId)))
    .returning({ id: suppliers.id });
  if (!row) throw new ServiceError("Supplier not found.");
}

/** Only a supplier with no bills; one that was bought from is hidden instead. */
export async function deleteSupplier(shopId: ShopId, id: number): Promise<void> {
  await getDb().transaction(async (tx) => {
    const [supplier] = await tx
      .select()
      .from(suppliers)
      .where(and(eq(suppliers.id, id), eq(suppliers.shopId, shopId)))
      .for("update");
    if (!supplier) throw new ServiceError("Supplier not found.");
    const [{ n }] = await tx.select({ n: count() }).from(purchaseBills).where(eq(purchaseBills.supplierId, id));
    if (n > 0) throw new ServiceError(`${supplier.name} has ${n} bill${n === 1 ? "" : "s"}. Hide it instead: the bills stay.`);
    await tx.delete(suppliers).where(and(eq(suppliers.id, id), eq(suppliers.shopId, shopId)));
  });
}
