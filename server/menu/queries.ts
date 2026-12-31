import "server-only";
import { cache } from "react";
import { and, asc, count, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  dealSlotOptions,
  dealSlots,
  inventoryItems,
  menuCategories,
  menuItems,
  menuItemVariants,
  orderItems,
  recipes,
} from "@/db/schema";
import type { ShopId } from "@/server/auth/shop";

/**
 * Every query here starts from a shop-filtered table. Rows joined to it through their
 * parent (a category's items, an item's sizes, a size's recipe) are in the same shop by
 * construction: each of those links is a two-column `(shop_id, id)` foreign key.
 */

/** Whole menu for the admin list: categories → items → variants (+ recipe/slot counts). */
export async function listMenu(shopId: ShopId) {
  return getDb().query.menuCategories.findMany({
    where: eq(menuCategories.shopId, shopId),
    orderBy: [asc(menuCategories.sortOrder), asc(menuCategories.name)],
    with: {
      items: {
        orderBy: [asc(menuItems.sortOrder), asc(menuItems.name)],
        with: {
          variants: {
            orderBy: [asc(menuItemVariants.sortOrder), asc(menuItemVariants.id)],
            with: {
              // The amounts too, so the list can point out one that looks like a typing mistake.
              recipes: {
                columns: { id: true, quantity: true },
                with: { inventoryItem: { columns: { name: true, baseUnit: true, packSize: true } } },
              },
              dealSlots: { columns: { id: true } },
            },
          },
        },
      },
    },
  });
}

export type MenuCategoryWithItems = Awaited<ReturnType<typeof listMenu>>[number];
export type MenuListItem = MenuCategoryWithItems["items"][number];

export async function listCategories(shopId: ShopId) {
  return getDb()
    .select()
    .from(menuCategories)
    .where(eq(menuCategories.shopId, shopId))
    .orderBy(asc(menuCategories.sortOrder), asc(menuCategories.name));
}

/** Active inventory items, minimal shape for the recipe editor. */
export async function listInventoryForRecipes(shopId: ShopId) {
  return getDb()
    .select({
      id: inventoryItems.id,
      name: inventoryItems.name,
      baseUnit: inventoryItems.baseUnit,
      displayUnit: inventoryItems.displayUnit,
      packSize: inventoryItems.packSize,
      packLabel: inventoryItems.packLabel,
      avgCost: inventoryItems.avgCost,
      currentQty: inventoryItems.currentQty,
      /** How many recipe lines use it — the ingredient picker shows popular ones first. */
      usedIn: count(recipes.id),
    })
    .from(inventoryItems)
    .leftJoin(recipes, eq(recipes.inventoryItemId, inventoryItems.id))
    .where(and(eq(inventoryItems.shopId, shopId), eq(inventoryItems.isActive, true)))
    .groupBy(inventoryItems.id)
    .orderBy(asc(inventoryItems.name));
}

/** Sizes that already have a recipe, for "copy from another item" (single items only). */
export async function listRecipeSources(shopId: ShopId) {
  return getDb()
    .select({
      variantId: menuItemVariants.id,
      variantName: menuItemVariants.name,
      itemId: menuItems.id,
      itemName: menuItems.name,
      lines: count(recipes.id),
    })
    .from(recipes)
    .innerJoin(menuItemVariants, eq(menuItemVariants.id, recipes.variantId))
    .innerJoin(menuItems, eq(menuItems.id, menuItemVariants.menuItemId))
    .where(and(eq(menuItems.shopId, shopId), eq(menuItems.kind, "single")))
    .groupBy(menuItemVariants.id, menuItemVariants.name, menuItems.id, menuItems.name)
    .orderBy(asc(menuItems.name), asc(menuItemVariants.sortOrder));
}

export type RecipeSource = Awaited<ReturnType<typeof listRecipeSources>>[number];

/** Active single items with no recipe on any active size — the Menu tab badge. */
export async function countItemsWithoutRecipe(shopId: ShopId): Promise<number> {
  const [row] = await getDb()
    .select({ n: count() })
    .from(menuItems)
    .where(
      and(
        eq(menuItems.shopId, shopId),
        eq(menuItems.isActive, true),
        eq(menuItems.kind, "single"),
        sql`not exists (select 1 from ${recipes} r join ${menuItemVariants} v on v.id = r.variant_id where v.menu_item_id = ${menuItems.id} and v.is_active = true)`
      )
    );
  return row?.n ?? 0;
}

export type InventoryChoice = Awaited<ReturnType<typeof listInventoryForRecipes>>[number];

/** Every active size of every active single item — what a deal slot can offer. */
export async function listVariantChoices(shopId: ShopId) {
  return getDb()
    .select({
      variantId: menuItemVariants.id,
      variantName: menuItemVariants.name,
      itemId: menuItems.id,
      itemName: menuItems.name,
      categoryId: menuCategories.id,
      categoryName: menuCategories.name,
      price: menuItemVariants.price,
    })
    .from(menuItemVariants)
    .innerJoin(menuItems, eq(menuItems.id, menuItemVariants.menuItemId))
    .innerJoin(menuCategories, eq(menuCategories.id, menuItems.categoryId))
    .where(
      and(
        eq(menuItems.shopId, shopId),
        eq(menuItemVariants.isActive, true),
        eq(menuItems.isActive, true),
        eq(menuItems.kind, "single")
      )
    )
    .orderBy(
      asc(menuCategories.sortOrder),
      asc(menuItems.sortOrder),
      asc(menuItems.name),
      asc(menuItemVariants.sortOrder)
    );
}

export type VariantChoice = Awaited<ReturnType<typeof listVariantChoices>>[number];

/** Memoised per request: generateMetadata and the page both call it. */
export const getMenuItemDetails = cache(async (shopId: ShopId, id: number) => {
  const db = getDb();
  const item = await db.query.menuItems.findFirst({
    where: and(eq(menuItems.id, id), eq(menuItems.shopId, shopId)),
    with: {
      category: true,
      variants: {
        orderBy: [asc(menuItemVariants.sortOrder), asc(menuItemVariants.id)],
        with: {
          recipes: {
            with: {
              inventoryItem: {
                columns: {
                  id: true,
                  name: true,
                  baseUnit: true,
                  displayUnit: true,
                  packSize: true,
                  packLabel: true,
                  avgCost: true,
                  isActive: true,
                },
              },
            },
          },
          dealSlots: {
            orderBy: (slots, { asc: ascFn }) => [ascFn(slots.sortOrder), ascFn(slots.id)],
            with: {
              options: {
                with: {
                  variant: {
                    columns: { id: true, name: true, isActive: true, price: true },
                    with: {
                      item: { columns: { id: true, name: true, isActive: true } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });
  if (!item) return null;

  const variantIds = item.variants.map((v) => v.id);
  const [categories, inventory, variantChoices, recipeSources, [soldRow], soldByVariant, dealRows] =
    await Promise.all([
      listCategories(shopId),
      listInventoryForRecipes(shopId),
      item.kind === "deal" ? listVariantChoices(shopId) : Promise.resolve([] as VariantChoice[]),
      item.kind === "single" ? listRecipeSources(shopId) : Promise.resolve([] as RecipeSource[]),
      // Order lines link to the menu with single-column SET NULL keys, which no composite key
      // guards, so these counts name the shop themselves.
      db
        .select({ n: count() })
        .from(orderItems)
        .where(and(eq(orderItems.shopId, shopId), eq(orderItems.menuItemId, id))),
      // Per size as well as per item: deleting one size is blocked by that size's own history,
      // not the item's, so the sheet has to know which of them was actually sold.
      variantIds.length > 0
        ? db
            .select({ variantId: orderItems.variantId, n: count() })
            .from(orderItems)
            .where(and(eq(orderItems.shopId, shopId), inArray(orderItems.variantId, variantIds)))
            .groupBy(orderItems.variantId)
        : Promise.resolve([] as { variantId: number; n: number }[]),
      // Named, so a blocked delete can point at the deals rather than just counting them.
      variantIds.length > 0
        ? db
            .selectDistinct({
              variantId: dealSlotOptions.variantId,
              dealItemId: menuItems.id,
              dealName: menuItems.name,
              slotLabel: dealSlots.label,
              isLive: menuItems.isActive,
            })
            .from(dealSlotOptions)
            .innerJoin(dealSlots, eq(dealSlots.id, dealSlotOptions.slotId))
            .innerJoin(menuItemVariants, eq(menuItemVariants.id, dealSlots.dealVariantId))
            .innerJoin(menuItems, eq(menuItems.id, menuItemVariants.menuItemId))
            .where(inArray(dealSlotOptions.variantId, variantIds))
            .orderBy(asc(menuItems.name))
        : Promise.resolve([] as VariantDealUsage[]),
    ]);

  const soldLinesByVariant = new Map(soldByVariant.map((r) => [r.variantId, r.n]));
  // The item-level list drops the size, so a deal slot offering two sizes of this item would
  // otherwise appear twice in the menu-item sheet.
  const dealUsages: DealUsage[] = [
    ...new Map(
      dealRows.map((r) => [
        `${r.dealItemId}-${r.slotLabel}`,
        { dealItemId: r.dealItemId, dealName: r.dealName, slotLabel: r.slotLabel, isLive: r.isLive },
      ])
    ).values(),
  ];

  // What blocks a delete (sold lines, offered inside a deal), so the sheet can explain.
  return {
    item,
    categories,
    inventory,
    variantChoices,
    recipeSources,
    orderLines: soldRow?.n ?? 0,
    dealUsages,
    soldLinesByVariant,
    variantDealUsages: dealRows,
  };
});

/** A deal that offers one of this item's sizes — what blocks deleting it. */
export interface DealUsage {
  dealItemId: number;
  dealName: string;
  slotLabel: string;
  isLive: boolean;
}

/** The same, but keeping the size it applies to, for deleting one size rather than the item. */
export interface VariantDealUsage extends DealUsage {
  variantId: number;
}

export type MenuItemDetails = NonNullable<Awaited<ReturnType<typeof getMenuItemDetails>>>;
export type MenuItemFull = MenuItemDetails["item"];
export type VariantFull = MenuItemFull["variants"][number];
export type RecipeLine = VariantFull["recipes"][number];
export type DealSlotFull = VariantFull["dealSlots"][number];
