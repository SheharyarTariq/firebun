import "server-only";
import { and, asc, count, desc, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { getDb, type DbOrTx } from "@/db";
import { catalogProducts, inventoryItems, type CatalogProduct, type ProductCategory } from "@/db/schema";
import type { ShopId } from "@/server/auth/shop";
import { ServiceError } from "@/server/errors";
import { capsName, isUnitCompatible, type BaseUnit, type DisplayUnit } from "@/utils/helper";

/**
 * The common product list. Everything above "The shop's side" is the
 * super admin's (`requireSuperAdmin` in the actions). It is also the one place the platform
 * writes to a shop's rows, and only to two columns of `inventory_items`: which product an item
 * is, and whether it was left out. A shop's names, units, stock, costs and recipes never move.
 */

const round3 = (value: number) => Math.round((value + Number.EPSILON) * 1e3) / 1e3;

export interface ProductInput {
  name: string;
  brand?: string | null;
  category: ProductCategory;
  baseUnit: BaseUnit;
  displayUnit: DisplayUnit;
  /** Base units. */
  packSize?: number | null;
  packLabel?: string | null;
  isActive?: boolean;
}

/** Items typed by shops, addressed the way the super admin sees them: by name and unit. */
export interface ItemGroup {
  name: string;
  baseUnit: BaseUnit;
}

function normalise(input: ProductInput) {
  if (!isUnitCompatible(input.displayUnit, input.baseUnit)) {
    throw new ServiceError("Display unit does not match the base unit.", { displayUnit: "Wrong unit" });
  }
  const name = capsName(input.name);
  if (!name) throw new ServiceError("Give the product a name.", { name: "Required" });
  const packSize = input.packSize && input.packSize > 0 ? round3(input.packSize) : null;
  return {
    name,
    brand: input.brand ? capsName(input.brand) || null : null,
    category: input.category,
    baseUnit: input.baseUnit,
    displayUnit: input.displayUnit,
    packSize,
    packLabel: packSize === null ? null : input.packLabel?.trim() || null,
  };
}

async function assertNameFree(tx: DbOrTx, name: string, exceptId?: number) {
  const [dup] = await tx
    .select({ isActive: catalogProducts.isActive })
    .from(catalogProducts)
    .where(and(eq(catalogProducts.name, name), exceptId ? ne(catalogProducts.id, exceptId) : undefined));
  if (!dup) return;
  throw new ServiceError(
    dup.isActive ? `${name} is already in the list.` : `${name} is in the list but hidden. Turn it back on instead.`,
    { name: dup.isActive ? "Already in the list" : "Hidden — turn it back on" }
  );
}

async function lockProduct(tx: DbOrTx, id: number): Promise<CatalogProduct> {
  const [product] = await tx.select().from(catalogProducts).where(eq(catalogProducts.id, id)).for("update");
  if (!product) throw new ServiceError("Product not found.");
  return product;
}

async function linkedItems(tx: DbOrTx, productId: number): Promise<number> {
  const [{ n }] = await tx.select({ n: count() }).from(inventoryItems).where(eq(inventoryItems.catalogProductId, productId));
  return n;
}

/** Matches every unmatched item in every shop that has this name and unit. */
async function linkGroup(tx: DbOrTx, product: Pick<CatalogProduct, "id" | "baseUnit">, group: ItemGroup): Promise<number> {
  const rows = await tx
    .update(inventoryItems)
    .set({ catalogProductId: product.id, catalogSkipped: false })
    .where(
      and(
        isNull(inventoryItems.catalogProductId),
        eq(inventoryItems.name, capsName(group.name)),
        // Never across units: 5 kg and 5 pieces cannot be added up.
        eq(inventoryItems.baseUnit, product.baseUnit)
      )
    )
    .returning({ id: inventoryItems.id });
  return rows.length;
}

/**
 * Adds a product, for every shop to pick. Items already called exactly that are matched to it,
 * and so is `from` — the name a shop typed, when the super admin tidied it up on the way in.
 */
export async function createProduct(input: ProductInput, from?: ItemGroup): Promise<{ id: number; linked: number }> {
  const values = normalise(input);
  if (from && from.baseUnit !== values.baseUnit) {
    throw new ServiceError("Keep the unit the shop used, or its stock cannot be matched.", { baseUnit: "Different unit" });
  }
  return getDb().transaction(async (tx) => {
    await assertNameFree(tx, values.name);
    const [product] = await tx.insert(catalogProducts).values(values).returning();
    let linked = await linkGroup(tx, product, product);
    if (from && capsName(from.name) !== product.name) linked += await linkGroup(tx, product, from);
    return { id: product.id, linked };
  });
}

export async function updateProduct(id: number, input: ProductInput): Promise<void> {
  const values = normalise(input);
  await getDb().transaction(async (tx) => {
    const product = await lockProduct(tx, id);
    await assertNameFree(tx, values.name, id);
    if (values.baseUnit !== product.baseUnit && (await linkedItems(tx, id)) > 0) {
      throw new ServiceError("Shops already stock this product, so its unit cannot change.", { baseUnit: "Locked" });
    }
    const [updated] = await tx
      .update(catalogProducts)
      .set({ ...values, isActive: input.isActive ?? product.isActive, updatedAt: new Date() })
      .where(eq(catalogProducts.id, id))
      .returning();
    if (updated.name !== product.name || updated.baseUnit !== product.baseUnit) await linkGroup(tx, updated, updated);
  });
}

/** Only while no shop stocks it; after that it is hidden instead, or its history falls apart. */
export async function deleteProduct(id: number): Promise<void> {
  await getDb().transaction(async (tx) => {
    const product = await lockProduct(tx, id);
    if ((await linkedItems(tx, id)) > 0) {
      throw new ServiceError(`Shops already stock ${product.name}. Hide it instead: they keep it, and nobody new can add it.`);
    }
    await tx.delete(catalogProducts).where(eq(catalogProducts.id, id));
  });
}

/** "FRIES MACK" is MACK FRIES: matches a name shops typed to a product already in the list. */
export async function matchItems(group: ItemGroup, productId: number): Promise<{ linked: number }> {
  return getDb().transaction(async (tx) => {
    const product = await lockProduct(tx, productId);
    if (product.baseUnit !== group.baseUnit) {
      throw new ServiceError(`${product.name} is counted in ${product.baseUnit}, but ${group.name} is counted in ${group.baseUnit}.`);
    }
    const linked = await linkGroup(tx, product, group);
    if (linked === 0) throw new ServiceError("Nothing left to match. Refresh the page.");
    return { linked };
  });
}

/** Undoes a wrong match; the items go back under "Added by shops". */
export async function unmatchItems(productId: number, name: string): Promise<{ unlinked: number }> {
  const rows = await getDb()
    .update(inventoryItems)
    .set({ catalogProductId: null })
    .where(and(eq(inventoryItems.catalogProductId, productId), eq(inventoryItems.name, capsName(name))))
    .returning({ id: inventoryItems.id });
  if (rows.length === 0) throw new ServiceError("Nothing left to undo. Refresh the page.");
  return { unlinked: rows.length };
}

/** Leaves a name out of the common list (or brings it back for another look). */
export async function setItemsSkipped(group: ItemGroup, skipped: boolean): Promise<void> {
  await getDb()
    .update(inventoryItems)
    .set({ catalogSkipped: skipped })
    .where(
      and(
        isNull(inventoryItems.catalogProductId),
        eq(inventoryItems.name, capsName(group.name)),
        eq(inventoryItems.baseUnit, group.baseUnit)
      )
    );
}

// ---------------------------------------------------------------------------
// The shop's side
// ---------------------------------------------------------------------------

/**
 * The product an item is by its exact name and unit, or null. Call it in the transaction that
 * saves the item, before locking the item: the product is held so its unit cannot change under it.
 */
export async function findProductByName(db: DbOrTx, name: string, baseUnit: BaseUnit): Promise<number | null> {
  const [row] = await db
    .select({ id: catalogProducts.id })
    .from(catalogProducts)
    .where(and(eq(catalogProducts.name, name), eq(catalogProducts.baseUnit, baseUnit)))
    .for("share");
  return row?.id ?? null;
}

export interface AddedProducts {
  added: { id: number; name: string }[];
  /** The shop's items these products already were, under whatever name it uses. */
  already: { id: number; name: string; isActive: boolean }[];
}

/**
 * Puts products from the common list on a shop's shelves, empty: name, units and pack are
 * copied and are the shop's to change. A product it already has (matched, or an item of the
 * same name) is left alone, so ticking it twice does no harm.
 */
export async function addProductsToShop(
  shopId: ShopId,
  productIds: number[]
): Promise<AddedProducts> {
  const ids = [...new Set(productIds)];
  if (ids.length === 0) throw new ServiceError("Pick at least one product.");
  return getDb().transaction(async (tx) => {
    const products = await tx
      .select()
      .from(catalogProducts)
      .where(and(inArray(catalogProducts.id, ids), eq(catalogProducts.isActive, true)))
      .orderBy(asc(catalogProducts.id))
      // Held until the items are in: the unit copied here must still be the product's.
      .for("share");
    if (products.length === 0) throw new ServiceError("These products are no longer in the list. Refresh the page.");

    const mine = await tx
      .select({ productId: inventoryItems.catalogProductId })
      .from(inventoryItems)
      .where(and(eq(inventoryItems.shopId, shopId), inArray(inventoryItems.catalogProductId, ids)));
    const linked = new Set(mine.map((m) => m.productId));

    const fresh = products.filter((p) => !linked.has(p.id)).sort((a, b) => a.name.localeCompare(b.name));
    const added =
      fresh.length === 0
        ? []
        : await tx
            .insert(inventoryItems)
            .values(
              fresh.map((p) => ({
                shopId,
                name: p.name,
                baseUnit: p.baseUnit,
                displayUnit: p.displayUnit,
                packSize: p.packSize,
                packLabel: p.packLabel,
                catalogProductId: p.id,
              }))
            )
            // An item of that name is already on the shelf (or two phones added it at once).
            .onConflictDoNothing({ target: [inventoryItems.shopId, inventoryItems.name] })
            .returning({ id: inventoryItems.id, name: inventoryItems.name });
    const fromList = new Set(added.map((a) => a.id));
    const have = await tx
      .select({ id: inventoryItems.id, name: inventoryItems.name, isActive: inventoryItems.isActive })
      .from(inventoryItems)
      .where(
        and(
          eq(inventoryItems.shopId, shopId),
          or(inArray(inventoryItems.catalogProductId, ids), inArray(inventoryItems.name, products.map((p) => p.name)))
        )
      )
      .orderBy(desc(inventoryItems.isActive), asc(inventoryItems.id));
    return { added, already: have.filter((h) => !fromList.has(h.id)) };
  });
}
