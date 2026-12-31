import "server-only";
import { and, asc, count, eq, inArray, isNull, max, ne } from "drizzle-orm";
import { getDb, type DbOrTx } from "@/db";
import {
  dealSlotOptions,
  dealSlots,
  inventoryItems,
  menuCategories,
  menuItems,
  menuItemVariants,
  recipes,
  type MenuItemKind,
} from "@/db/schema";
import type { ShopId } from "@/server/auth/shop";
import { ServiceError } from "@/server/errors";
import { suggestFoodImage } from "@/utils/food-images";
import { capsName, roundMoney, slugify } from "@/utils/helper";

/**
 * Every function takes the caller's shop and finds each record it is given by id *within*
 * that shop, so another shop's id is "not found". New rows are stamped with the shop; the
 * two-column foreign keys then refuse any link to a row of another shop.
 */

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1e3) / 1e3;

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

/**
 * One category per name in a shop, whatever case it was typed in. Names are stored in
 * capitals (`capsName`), so this is a plain comparison; the unique index backs it up.
 */
async function assertCategoryNameFree(db: DbOrTx, shopId: ShopId, name: string, exceptId?: number) {
  if (!name) throw new ServiceError("Give the category a name.", { name: "Required" });
  const [dup] = await db
    .select({ id: menuCategories.id })
    .from(menuCategories)
    .where(
      and(
        eq(menuCategories.shopId, shopId),
        eq(menuCategories.name, name),
        exceptId ? ne(menuCategories.id, exceptId) : undefined
      )
    );
  if (dup) throw new ServiceError(`There is already a category called ${name}.`, { name: `${name} already exists` });
}

export async function createCategory(shopId: ShopId, rawName: string) {
  const db = getDb();
  const name = capsName(rawName);
  await assertCategoryNameFree(db, shopId, name);
  const [{ m }] = await db
    .select({ m: max(menuCategories.sortOrder) })
    .from(menuCategories)
    .where(eq(menuCategories.shopId, shopId));
  const [row] = await db
    .insert(menuCategories)
    .values({ shopId, name, sortOrder: (m ?? -1) + 1 })
    .returning();
  return row;
}

export async function updateCategory(
  shopId: ShopId,
  id: number,
  input: { name: string; isActive: boolean }
) {
  const db = getDb();
  const name = capsName(input.name);
  await assertCategoryNameFree(db, shopId, name, id);
  const [row] = await db
    .update(menuCategories)
    .set({ name, isActive: input.isActive })
    .where(and(eq(menuCategories.id, id), eq(menuCategories.shopId, shopId)))
    .returning();
  if (!row) throw new ServiceError("Category not found.");
  return row;
}

/** Swaps the category with its neighbour and renumbers sort_order 0..n-1. */
export async function moveCategory(shopId: ShopId, id: number, direction: "up" | "down") {
  await getDb().transaction(async (tx) => {
    const all = await tx
      .select({ id: menuCategories.id })
      .from(menuCategories)
      .where(eq(menuCategories.shopId, shopId))
      .orderBy(asc(menuCategories.sortOrder), asc(menuCategories.name));
    const index = all.findIndex((c) => c.id === id);
    if (index < 0) throw new ServiceError("Category not found.");
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= all.length) return;

    const order = all.map((c) => c.id);
    [order[index], order[target]] = [order[target], order[index]];
    for (let i = 0; i < order.length; i++) {
      await tx
        .update(menuCategories)
        .set({ sortOrder: i })
        .where(and(eq(menuCategories.id, order[i]), eq(menuCategories.shopId, shopId)));
    }
  });
}

/** Only an empty category can go; items must be moved or deleted first. */
export async function deleteCategory(shopId: ShopId, id: number) {
  await getDb().transaction(async (tx) => {
    const [category] = await tx
      .select()
      .from(menuCategories)
      .where(and(eq(menuCategories.id, id), eq(menuCategories.shopId, shopId)))
      .for("update");
    if (!category) throw new ServiceError("Category not found.");
    const [{ n }] = await tx.select({ n: count() }).from(menuItems).where(eq(menuItems.categoryId, id));
    if (n > 0) {
      throw new ServiceError(`${category.name} still has ${n} item${n === 1 ? "" : "s"}. Move or delete them first.`);
    }
    await tx
      .delete(menuCategories)
      .where(and(eq(menuCategories.id, id), eq(menuCategories.shopId, shopId)));

    const rest = await tx
      .select({ id: menuCategories.id })
      .from(menuCategories)
      .where(eq(menuCategories.shopId, shopId))
      .orderBy(asc(menuCategories.sortOrder), asc(menuCategories.name));
    for (let i = 0; i < rest.length; i++) {
      await tx
        .update(menuCategories)
        .set({ sortOrder: i })
        .where(and(eq(menuCategories.id, rest[i].id), eq(menuCategories.shopId, shopId)));
    }
  });
}

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------

export interface VariantInput {
  name: string;
  price: number;
}

export interface CreateMenuItemInput {
  categoryId: number;
  name: string;
  kind: MenuItemKind;
  description?: string | null;
  imageUrl: string | null;
  variants: VariantInput[];
}

function assertUniqueVariantNames(variants: VariantInput[]) {
  const seen = new Set<string>();
  for (const v of variants) {
    const key = capsName(v.name);
    if (!key) throw new ServiceError("Every size needs a name.", { variants: "Missing name" });
    if (seen.has(key)) {
      throw new ServiceError(`Size ${key} is listed twice.`, {
        variants: "Duplicate size",
      });
    }
    seen.add(key);
  }
}

/**
 * One menu item (or deal) per name in a shop: "nuggets" and "NUGGETS" are the same item, so
 * the second is refused rather than becoming a twin on the counter and in the reports. Hidden
 * items count too — the answer then is to show the old one again.
 */
async function assertItemNameFree(tx: DbOrTx, shopId: ShopId, name: string, exceptId?: number) {
  if (!name) throw new ServiceError("Give it a name.", { name: "Required" });
  const [dup] = await tx
    .select({ isActive: menuItems.isActive, category: menuCategories.name })
    .from(menuItems)
    .innerJoin(menuCategories, eq(menuCategories.id, menuItems.categoryId))
    .where(
      and(
        eq(menuItems.shopId, shopId),
        eq(menuItems.name, name),
        exceptId ? ne(menuItems.id, exceptId) : undefined
      )
    );
  if (!dup) return;
  throw new ServiceError(
    dup.isActive
      ? `${name} is already on the menu, under ${dup.category}.`
      : `${name} already exists under ${dup.category}, hidden. Show it again instead of adding it twice.`,
    { name: dup.isActive ? `Already on the menu, under ${dup.category}` : `Already exists under ${dup.category}, hidden` }
  );
}

/** Unique within the shop: two shops can both sell a "zinger-burger". */
async function uniqueSlug(
  tx: DbOrTx,
  shopId: ShopId,
  name: string,
  exceptId?: number
): Promise<string> {
  const base = slugify(name) || "item";
  for (let n = 0; n < 50; n++) {
    const candidate = n === 0 ? base : `${base}-${n + 1}`;
    const [existing] = await tx
      .select({ id: menuItems.id })
      .from(menuItems)
      .where(
        and(
          eq(menuItems.shopId, shopId),
          eq(menuItems.slug, candidate),
          exceptId ? ne(menuItems.id, exceptId) : undefined
        )
      );
    if (!existing) return candidate;
  }
  return `${base}-${Date.now()}`;
}

export async function createMenuItem(
  shopId: ShopId,
  input: CreateMenuItemInput
): Promise<{ id: number }> {
  if (input.variants.length === 0) {
    throw new ServiceError("Add at least one price.", { variants: "Required" });
  }
  assertUniqueVariantNames(input.variants);

  return getDb().transaction(async (tx) => {
    const [category] = await tx
      .select({ id: menuCategories.id })
      .from(menuCategories)
      .where(and(eq(menuCategories.id, input.categoryId), eq(menuCategories.shopId, shopId)));
    if (!category) throw new ServiceError("Pick a category.", { categoryId: "Unknown category" });
    const name = capsName(input.name);
    await assertItemNameFree(tx, shopId, name);

    const [{ m }] = await tx
      .select({ m: max(menuItems.sortOrder) })
      .from(menuItems)
      .where(eq(menuItems.categoryId, input.categoryId));

    const [item] = await tx
      .insert(menuItems)
      .values({
        shopId,
        categoryId: input.categoryId,
        name,
        kind: input.kind,
        slug: await uniqueSlug(tx, shopId, name),
        description: input.description?.trim() || null,
        imageUrl: input.imageUrl,
        sortOrder: (m ?? -1) + 1,
      })
      .returning({ id: menuItems.id });

    await tx.insert(menuItemVariants).values(
      input.variants.map((v, i) => ({
        shopId,
        menuItemId: item.id,
        name: capsName(v.name),
        price: roundMoney(v.price),
        sortOrder: i,
      }))
    );

    return item;
  });
}

/**
 * Sets the order of a category's items from the counter. The counter only shows active items,
 * so hidden ones are not in `itemIds`: they keep their slots, and the submitted ids fill the
 * positions the submitted items held, in their new order. Renumbers 0..n-1.
 */
export async function reorderMenuItems(shopId: ShopId, categoryId: number, itemIds: number[]) {
  await getDb().transaction(async (tx) => {
    const all = await tx
      .select({ id: menuItems.id })
      .from(menuItems)
      .where(and(eq(menuItems.categoryId, categoryId), eq(menuItems.shopId, shopId)))
      .orderBy(asc(menuItems.sortOrder), asc(menuItems.name))
      .for("update");

    const known = new Set(all.map((i) => i.id));
    if (new Set(itemIds).size !== itemIds.length || itemIds.some((id) => !known.has(id))) {
      throw new ServiceError("The menu changed — refresh and try again.");
    }

    const moved = new Set(itemIds);
    let next = 0;
    const order = all.map((i) => (moved.has(i.id) ? itemIds[next++] : i.id));
    for (let i = 0; i < order.length; i++) {
      await tx
        .update(menuItems)
        .set({ sortOrder: i })
        .where(and(eq(menuItems.id, order[i]), eq(menuItems.shopId, shopId)));
    }
  });
}

export interface UpdateMenuItemInput {
  categoryId: number;
  name: string;
  description?: string | null;
  imageUrl: string | null;
  isActive: boolean;
  isAvailable: boolean;
  showOnPublicMenu: boolean;
}

export async function updateMenuItem(shopId: ShopId, id: number, input: UpdateMenuItemInput) {
  return getDb().transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(menuItems)
      .where(and(eq(menuItems.id, id), eq(menuItems.shopId, shopId)))
      .for("update");
    if (!existing) throw new ServiceError("Menu item not found.");

    const [category] = await tx
      .select({ id: menuCategories.id })
      .from(menuCategories)
      .where(and(eq(menuCategories.id, input.categoryId), eq(menuCategories.shopId, shopId)));
    if (!category) throw new ServiceError("Pick a category.", { categoryId: "Unknown category" });

    // Normalise once: the same text typed again must keep the item's existing slug.
    const name = capsName(input.name);
    await assertItemNameFree(tx, shopId, name, id);

    // A moved item goes to the end of its new category rather than reusing its old number.
    let sortOrder = existing.sortOrder;
    if (existing.categoryId !== input.categoryId) {
      const [{ m }] = await tx
        .select({ m: max(menuItems.sortOrder) })
        .from(menuItems)
        .where(eq(menuItems.categoryId, input.categoryId));
      sortOrder = (m ?? -1) + 1;
    }

    const [row] = await tx
      .update(menuItems)
      .set({
        categoryId: input.categoryId,
        sortOrder,
        name,
        slug:
          existing.name === name && existing.slug
            ? existing.slug
            : await uniqueSlug(tx, shopId, name, id),
        description: input.description?.trim() || null,
        imageUrl: input.imageUrl,
        isActive: input.isActive,
        isAvailable: input.isAvailable,
        showOnPublicMenu: input.showOnPublicMenu,
        updatedAt: new Date(),
      })
      .where(and(eq(menuItems.id, id), eq(menuItems.shopId, shopId)))
      .returning();
    return row;
  });
}

/**
 * Gives every item on the menu that has no picture the one its name suggests; a picture
 * somebody chose is never replaced. Returns how many got one.
 */
export async function addSuggestedImages(shopId: ShopId): Promise<number> {
  return getDb().transaction(async (tx) => {
    const items = await tx
      .select({
        id: menuItems.id,
        name: menuItems.name,
        kind: menuItems.kind,
        description: menuItems.description,
        categoryName: menuCategories.name,
      })
      .from(menuItems)
      .innerJoin(menuCategories, eq(menuCategories.id, menuItems.categoryId))
      .where(and(eq(menuItems.shopId, shopId), eq(menuItems.isActive, true), isNull(menuItems.imageUrl)))
      .for("update", { of: menuItems });

    const idsByImage = new Map<string, number[]>();
    for (const item of items) {
      const imageUrl = suggestFoodImage(item);
      if (imageUrl) idsByImage.set(imageUrl, [...(idsByImage.get(imageUrl) ?? []), item.id]);
    }
    let changed = 0;
    for (const [imageUrl, ids] of idsByImage) {
      await tx
        .update(menuItems)
        .set({ imageUrl, updatedAt: new Date() })
        .where(and(eq(menuItems.shopId, shopId), inArray(menuItems.id, ids)));
      changed += ids.length;
    }
    return changed;
  });
}

/** Sold-out toggle. Staff may call this from the counter. */
export async function setItemAvailability(shopId: ShopId, id: number, isAvailable: boolean) {
  const [row] = await getDb()
    .update(menuItems)
    .set({ isAvailable, updatedAt: new Date() })
    .where(and(eq(menuItems.id, id), eq(menuItems.shopId, shopId)))
    .returning({ id: menuItems.id, isAvailable: menuItems.isAvailable });
  if (!row) throw new ServiceError("Menu item not found.");
  return row;
}

// ---------------------------------------------------------------------------
// Variants (sizes)
// ---------------------------------------------------------------------------

async function assertVariantNameFree(
  tx: DbOrTx,
  itemId: number,
  name: string,
  exceptId?: number
) {
  const [dup] = await tx
    .select({ id: menuItemVariants.id })
    .from(menuItemVariants)
    .where(
      and(
        eq(menuItemVariants.menuItemId, itemId),
        eq(menuItemVariants.name, capsName(name)),
        exceptId ? ne(menuItemVariants.id, exceptId) : undefined
      )
    );
  if (dup) throw new ServiceError(`There is already a size called ${capsName(name)}.`, { name: `${capsName(name)} already exists` });
}

export async function addVariant(shopId: ShopId, itemId: number, input: VariantInput) {
  return getDb().transaction(async (tx) => {
    const [item] = await tx
      .select({ id: menuItems.id })
      .from(menuItems)
      .where(and(eq(menuItems.id, itemId), eq(menuItems.shopId, shopId)));
    if (!item) throw new ServiceError("Menu item not found.");
    await assertVariantNameFree(tx, itemId, input.name);
    const [{ m }] = await tx
      .select({ m: max(menuItemVariants.sortOrder) })
      .from(menuItemVariants)
      .where(eq(menuItemVariants.menuItemId, itemId));
    const [row] = await tx
      .insert(menuItemVariants)
      .values({
        shopId,
        menuItemId: itemId,
        name: capsName(input.name),
        price: roundMoney(input.price),
        sortOrder: (m ?? -1) + 1,
      })
      .returning();
    return row;
  });
}

export async function updateVariant(
  shopId: ShopId,
  id: number,
  input: VariantInput & { isActive: boolean }
) {
  return getDb().transaction(async (tx) => {
    const [variant] = await tx
      .select()
      .from(menuItemVariants)
      .where(and(eq(menuItemVariants.id, id), eq(menuItemVariants.shopId, shopId)))
      .for("update");
    if (!variant) throw new ServiceError("Size not found.");
    await assertVariantNameFree(tx, variant.menuItemId, input.name, id);

    if (variant.isActive && !input.isActive) {
      const [{ n }] = await tx
        .select({ n: count() })
        .from(menuItemVariants)
        .where(
          and(
            eq(menuItemVariants.menuItemId, variant.menuItemId),
            eq(menuItemVariants.isActive, true),
            ne(menuItemVariants.id, id)
          )
        );
      if (n === 0) {
        throw new ServiceError("An item needs at least one active size. Mark the item sold out instead.");
      }
    }

    const [row] = await tx
      .update(menuItemVariants)
      .set({ name: capsName(input.name), price: roundMoney(input.price), isActive: input.isActive })
      .where(and(eq(menuItemVariants.id, id), eq(menuItemVariants.shopId, shopId)))
      .returning();
    return row;
  });
}

/**
 * Removes an item with its sizes, recipes and deal slots. Refused once any size has been
 * sold or is offered inside a deal — those keep their history and are hidden instead.
 */
export async function deleteMenuItem(shopId: ShopId, id: number) {
  await getDb().transaction(async (tx) => {
    const [item] = await tx
      .select()
      .from(menuItems)
      .where(and(eq(menuItems.id, id), eq(menuItems.shopId, shopId)))
      .for("update");
    if (!item) throw new ServiceError("Menu item not found.");
    const variantIds = (
      await tx.select({ id: menuItemVariants.id }).from(menuItemVariants).where(eq(menuItemVariants.menuItemId, id))
    ).map((v) => v.id);

    // Past orders do not block: `order_items` keeps its own name, size and price snapshots,
    // and menu_item_id / variant_id / deal_slot_id are all ON DELETE SET NULL, so bills and
    // every finance figure survive. A deal that offers this item is live configuration and
    // does block — `assertOptionsValid` will not let a slot end up with no options.
    const [{ n: inDeals }] =
      variantIds.length > 0
        ? await tx.select({ n: count() }).from(dealSlotOptions).where(inArray(dealSlotOptions.variantId, variantIds))
        : [{ n: 0 }];
    if (inDeals > 0) {
      throw new ServiceError(`${item.name} is offered inside a deal. Remove it from the deal first, or hide it.`);
    }

    // Recipes and deal slots (with their options) cascade from the sizes.
    if (variantIds.length > 0) await tx.delete(menuItemVariants).where(inArray(menuItemVariants.id, variantIds));
    await tx.delete(menuItems).where(and(eq(menuItems.id, id), eq(menuItems.shopId, shopId)));
  });
}

export async function deleteVariant(shopId: ShopId, id: number) {
  await getDb().transaction(async (tx) => {
    const [variant] = await tx
      .select()
      .from(menuItemVariants)
      .where(and(eq(menuItemVariants.id, id), eq(menuItemVariants.shopId, shopId)))
      .for("update");
    if (!variant) throw new ServiceError("Size not found.");

    const [{ n: siblings }] = await tx
      .select({ n: count() })
      .from(menuItemVariants)
      .where(and(eq(menuItemVariants.menuItemId, variant.menuItemId), ne(menuItemVariants.id, id)));
    if (siblings === 0) throw new ServiceError("An item needs at least one size.");

    // Past orders no longer stand in the way: `order_items` keeps its own name, size and price
    // snapshots, and the FK is ON DELETE SET NULL, so those bills and every finance figure
    // survive the size going. A deal is different — it is live configuration, and
    // `assertOptionsValid` will not let a slot end up with no options.
    const [{ n: inDeals }] = await tx
      .select({ n: count() })
      .from(dealSlotOptions)
      .where(eq(dealSlotOptions.variantId, id));
    if (inDeals > 0) {
      throw new ServiceError("This size is offered in a deal. Remove it from the deal first, or hide it.");
    }

    await tx
      .delete(menuItemVariants)
      .where(and(eq(menuItemVariants.id, id), eq(menuItemVariants.shopId, shopId))); // recipes cascade
  });
}

// ---------------------------------------------------------------------------
// Recipes
// ---------------------------------------------------------------------------

export async function setRecipeLine(
  shopId: ShopId,
  variantId: number,
  inventoryItemId: number,
  quantityBase: number
) {
  const qty = round3(quantityBase);
  if (!(qty > 0)) throw new ServiceError("Quantity must be more than 0.", { qty: "Must be more than 0" });

  return getDb().transaction(async (tx) => {
    const [variant] = await tx
      .select({ id: menuItemVariants.id })
      .from(menuItemVariants)
      .where(and(eq(menuItemVariants.id, variantId), eq(menuItemVariants.shopId, shopId)));
    if (!variant) throw new ServiceError("Size not found.");
    const [ingredient] = await tx
      .select({ id: inventoryItems.id, isActive: inventoryItems.isActive })
      .from(inventoryItems)
      .where(and(eq(inventoryItems.id, inventoryItemId), eq(inventoryItems.shopId, shopId)));
    if (!ingredient) throw new ServiceError("Ingredient not found.", { inventoryItemId: "Unknown item" });
    if (!ingredient.isActive) throw new ServiceError("That inventory item is inactive.", { inventoryItemId: "Inactive" });

    const [row] = await tx
      .insert(recipes)
      .values({ shopId, variantId, inventoryItemId, quantity: qty })
      .onConflictDoUpdate({
        target: [recipes.variantId, recipes.inventoryItemId],
        set: { quantity: qty },
      })
      .returning();
    return row;
  });
}

export async function removeRecipeLine(shopId: ShopId, id: number) {
  const [row] = await getDb()
    .delete(recipes)
    .where(and(eq(recipes.id, id), eq(recipes.shopId, shopId)))
    .returning({ id: recipes.id });
  if (!row) throw new ServiceError("Recipe line not found.");
}

/**
 * Replaces the target size's recipe with a copy of another size's. Sizes of the same item
 * by default; `crossItem` allows any single item (e.g. all pizzas share a base recipe).
 */
export async function copyRecipe(
  shopId: ShopId,
  fromVariantId: number,
  toVariantId: number,
  options: { crossItem?: boolean } = {}
) {
  if (fromVariantId === toVariantId) throw new ServiceError("Pick a different size to copy from.");
  await getDb().transaction(async (tx) => {
    // Both sizes must be this shop's, even when copying across items.
    const rows = await tx
      .select({ id: menuItemVariants.id, menuItemId: menuItemVariants.menuItemId })
      .from(menuItemVariants)
      .where(
        and(
          inArray(menuItemVariants.id, [fromVariantId, toVariantId]),
          eq(menuItemVariants.shopId, shopId)
        )
      );
    if (rows.length !== 2) throw new ServiceError("Size not found.");
    if (!options.crossItem && rows[0].menuItemId !== rows[1].menuItemId) {
      throw new ServiceError("Recipes can only be copied between sizes of the same item.");
    }
    const source = await tx.select().from(recipes).where(eq(recipes.variantId, fromVariantId));
    if (source.length === 0) throw new ServiceError("That size has no recipe to copy.");

    await tx.delete(recipes).where(eq(recipes.variantId, toVariantId));
    await tx.insert(recipes).values(
      source.map((r) => ({
        shopId,
        variantId: toVariantId,
        inventoryItemId: r.inventoryItemId,
        quantity: r.quantity,
      }))
    );
  });
}

// ---------------------------------------------------------------------------
// Deals
// ---------------------------------------------------------------------------

export interface DealSlotInput {
  label: string;
  quantity: number;
  optionVariantIds: number[];
}

async function assertOptionsValid(tx: DbOrTx, shopId: ShopId, ids: number[]) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) throw new ServiceError("Pick at least one option.", { optionVariantIds: "Required" });
  const found = await tx
    .select({ id: menuItemVariants.id })
    .from(menuItemVariants)
    .innerJoin(menuItems, eq(menuItems.id, menuItemVariants.menuItemId))
    .where(
      and(
        inArray(menuItemVariants.id, unique),
        eq(menuItemVariants.shopId, shopId),
        eq(menuItems.kind, "single")
      )
    );
  if (found.length !== unique.length) {
    throw new ServiceError("One of the options is not a valid menu size.", { optionVariantIds: "Invalid option" });
  }
  return unique;
}

export async function addDealSlot(shopId: ShopId, dealVariantId: number, input: DealSlotInput) {
  return getDb().transaction(async (tx) => {
    const [variant] = await tx
      .select({ id: menuItemVariants.id, kind: menuItems.kind })
      .from(menuItemVariants)
      .innerJoin(menuItems, eq(menuItems.id, menuItemVariants.menuItemId))
      .where(and(eq(menuItemVariants.id, dealVariantId), eq(menuItemVariants.shopId, shopId)));
    if (!variant) throw new ServiceError("Deal not found.");
    if (variant.kind !== "deal") throw new ServiceError("Only deals can have slots.");

    const ids = await assertOptionsValid(tx, shopId, input.optionVariantIds);
    const [{ m }] = await tx
      .select({ m: max(dealSlots.sortOrder) })
      .from(dealSlots)
      .where(eq(dealSlots.dealVariantId, dealVariantId));
    const [slot] = await tx
      .insert(dealSlots)
      .values({
        shopId,
        dealVariantId,
        label: capsName(input.label),
        quantity: Math.max(1, Math.round(input.quantity)),
        sortOrder: (m ?? -1) + 1,
      })
      .returning();
    await tx
      .insert(dealSlotOptions)
      .values(ids.map((variantId) => ({ shopId, slotId: slot.id, variantId })));
    return slot;
  });
}

export async function updateDealSlot(shopId: ShopId, slotId: number, input: DealSlotInput) {
  return getDb().transaction(async (tx) => {
    const [slot] = await tx
      .select()
      .from(dealSlots)
      .where(and(eq(dealSlots.id, slotId), eq(dealSlots.shopId, shopId)))
      .for("update");
    if (!slot) throw new ServiceError("Slot not found.");
    const ids = await assertOptionsValid(tx, shopId, input.optionVariantIds);

    await tx
      .update(dealSlots)
      .set({ label: capsName(input.label), quantity: Math.max(1, Math.round(input.quantity)) })
      .where(and(eq(dealSlots.id, slotId), eq(dealSlots.shopId, shopId)));
    await tx.delete(dealSlotOptions).where(eq(dealSlotOptions.slotId, slotId));
    await tx
      .insert(dealSlotOptions)
      .values(ids.map((variantId) => ({ shopId, slotId, variantId })));
  });
}

export async function deleteDealSlot(shopId: ShopId, slotId: number) {
  await getDb().transaction(async (tx) => {
    const [slot] = await tx
      .select()
      .from(dealSlots)
      .where(and(eq(dealSlots.id, slotId), eq(dealSlots.shopId, shopId)))
      .for("update");
    if (!slot) throw new ServiceError("Slot not found.");

    // Past orders used to block this, which was odd once the whole deal became deletable.
    // `order_items.deal_slot_id` is ON DELETE SET NULL and the bill reads its own snapshots,
    // so the history is safe. What must not happen is a live deal left with nothing in it:
    // `placeOrder` refuses such a deal, so it would sit on the counter and fail on tap.
    const [{ n: siblings }] = await tx
      .select({ n: count() })
      .from(dealSlots)
      .where(and(eq(dealSlots.dealVariantId, slot.dealVariantId), ne(dealSlots.id, slotId)));
    if (siblings === 0) {
      throw new ServiceError("A deal needs at least one thing in it. Add the replacement first, or delete the whole deal.");
    }

    await tx
      .delete(dealSlots)
      .where(and(eq(dealSlots.id, slotId), eq(dealSlots.shopId, shopId))); // options cascade
  });
}
