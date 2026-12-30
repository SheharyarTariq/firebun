import "server-only";
import { cache } from "react";
import { and, asc, count, desc, eq, gte, isNull, lte, sum } from "drizzle-orm";
import { getDb } from "@/db";
import {
  menuCategories,
  menuItems,
  menuItemVariants,
  orderItems,
  orders,
  users,
  type OrderStatus,
} from "@/db/schema";
import type { ShopId } from "@/server/auth/shop";

// ---------------------------------------------------------------------------
// Counter catalogue
// ---------------------------------------------------------------------------

export interface CatalogOption {
  variantId: number;
  itemName: string;
  variantName: string;
  price: number;
  isAvailable: boolean;
}

export interface CatalogSlot {
  id: number;
  label: string;
  quantity: number;
  options: CatalogOption[];
}

export interface CatalogVariant {
  id: number;
  name: string;
  price: number;
  hasRecipe: boolean;
  slots: CatalogSlot[];
}

export interface CatalogItem {
  id: number;
  categoryId: number;
  name: string;
  kind: "single" | "deal";
  description: string | null;
  imageUrl: string | null;
  isAvailable: boolean;
  variants: CatalogVariant[];
}

export interface CatalogCategory {
  id: number;
  name: string;
  items: CatalogItem[];
}

/** Everything the counter needs to build an order, active items only (sold-out included, flagged). */
export async function getPosCatalog(shopId: ShopId): Promise<CatalogCategory[]> {
  // Items, sizes, slots and options hang off the shop's categories through two-column
  // foreign keys, so filtering the categories is enough to keep the whole tree in the shop.
  const rows = await getDb().query.menuCategories.findMany({
    where: and(eq(menuCategories.shopId, shopId), eq(menuCategories.isActive, true)),
    orderBy: [asc(menuCategories.sortOrder), asc(menuCategories.name)],
    with: {
      items: {
        where: eq(menuItems.isActive, true),
        orderBy: [asc(menuItems.sortOrder), asc(menuItems.name)],
        with: {
          variants: {
            where: eq(menuItemVariants.isActive, true),
            orderBy: [asc(menuItemVariants.sortOrder), asc(menuItemVariants.id)],
            with: {
              recipes: { columns: { id: true } },
              dealSlots: {
                orderBy: (slots, { asc: ascFn }) => [ascFn(slots.sortOrder), ascFn(slots.id)],
                with: {
                  options: {
                    with: {
                      variant: {
                        columns: { id: true, name: true, price: true, isActive: true },
                        with: { item: { columns: { name: true, isActive: true, isAvailable: true } } },
                      },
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

  return rows
    .map<CatalogCategory>((category) => ({
      id: category.id,
      name: category.name,
      items: category.items
        .filter((item) => item.variants.length > 0)
        .map<CatalogItem>((item) => ({
          id: item.id,
          categoryId: category.id,
          name: item.name,
          kind: item.kind,
          description: item.description,
          imageUrl: item.imageUrl,
          isAvailable: item.isAvailable,
          variants: item.variants.map<CatalogVariant>((variant) => ({
            id: variant.id,
            name: variant.name,
            price: variant.price,
            hasRecipe: variant.recipes.length > 0,
            slots: variant.dealSlots.map<CatalogSlot>((slot) => ({
              id: slot.id,
              label: slot.label,
              quantity: slot.quantity,
              options: slot.options
                .filter((o) => o.variant.isActive && o.variant.item.isActive)
                .map<CatalogOption>((o) => ({
                  variantId: o.variant.id,
                  itemName: o.variant.item.name,
                  variantName: o.variant.name,
                  price: o.variant.price,
                  isAvailable: o.variant.item.isAvailable,
                })),
            })),
          })),
        })),
    }))
    .filter((category) => category.items.length > 0);
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

export interface ListOrdersFilter {
  /** Inclusive business dates; a single day is `from === to`. */
  from: string;
  to: string;
  status?: OrderStatus;
}

export async function listOrders(shopId: ShopId, filter: ListOrdersFilter) {
  return getDb().query.orders.findMany({
    where: and(
      eq(orders.shopId, shopId),
      gte(orders.businessDate, filter.from),
      lte(orders.businessDate, filter.to),
      filter.status ? eq(orders.status, filter.status) : undefined
    ),
    // The number restarts every day, so the date has to sort first.
    orderBy: [desc(orders.businessDate), desc(orders.dailySeq)],
    with: {
      createdByUser: { columns: { name: true } },
      // Parent lines only: enough for the "2× Zinger Burger, Deal 1" summary.
      items: {
        where: isNull(orderItems.parentOrderItemId),
        orderBy: [asc(orderItems.id)],
        columns: { id: true, nameSnapshot: true, variantNameSnapshot: true, quantity: true },
      },
    },
  });
}

export type OrderListRow = Awaited<ReturnType<typeof listOrders>>[number];

export const getOrderDetails = cache(async (shopId: ShopId, id: number) => {
  const order = await getDb().query.orders.findFirst({
    where: and(eq(orders.id, id), eq(orders.shopId, shopId)),
    with: {
      createdByUser: { columns: { name: true } },
      cancelledByUser: { columns: { name: true } },
      items: { orderBy: [asc(orderItems.id)] },
    },
  });
  return order ?? null;
});

export type OrderDetails = NonNullable<Awaited<ReturnType<typeof getOrderDetails>>>;
export type OrderLine = OrderDetails["items"][number];

export async function countPendingOrders(shopId: ShopId): Promise<number> {
  const [row] = await getDb()
    .select({ n: count() })
    .from(orders)
    .where(and(eq(orders.shopId, shopId), eq(orders.status, "pending")));
  return row?.n ?? 0;
}

/**
 * Everything still owed, oldest first — deliberately **not** filtered by business date.
 * `countPendingOrders` above has always counted across all time for the tab badge, while the
 * orders screen only ever loads one day, so an unpaid order from Tuesday was counted but
 * unreachable. Credit makes that the common case, so this is the screen that answers the badge.
 */
export async function listUnpaidOrders(shopId: ShopId) {
  return getDb()
    .select({
      id: orders.id,
      dailySeq: orders.dailySeq,
      businessDate: orders.businessDate,
      createdAt: orders.createdAt,
      orderType: orders.orderType,
      total: orders.total,
      customerId: orders.customerId,
      customerName: orders.customerName,
      customerPhone: orders.customerPhone,
      createdByName: users.name,
    })
    .from(orders)
    .innerJoin(users, eq(users.id, orders.createdBy))
    .where(and(eq(orders.shopId, shopId), eq(orders.status, "pending")))
    .orderBy(asc(orders.createdAt));
}

export type UnpaidOrderRow = Awaited<ReturnType<typeof listUnpaidOrders>>[number];

/** Headline for the unpaid screen: how many and how much. */
export async function getUnpaidSummary(shopId: ShopId): Promise<{ orders: number; amount: number }> {
  const [row] = await getDb()
    .select({ n: count(), amount: sum(orders.total) })
    .from(orders)
    .where(and(eq(orders.shopId, shopId), eq(orders.status, "pending")));
  return { orders: row?.n ?? 0, amount: Number(row?.amount ?? 0) };
}

export interface DaySummary {
  completed: number;
  pending: number;
  cancelled: number;
  /** Σ total of completed orders. */
  revenue: number;
  /** Σ total of pending (unpaid delivery) orders. */
  pendingAmount: number;
}

/** Counts and totals over inclusive business dates (one day is `from === to`). */
export async function getOrderSummary(
  shopId: ShopId,
  { from, to }: { from: string; to: string }
): Promise<DaySummary> {
  const rows = await getDb()
    .select({ status: orders.status, n: count(), total: sum(orders.total) })
    .from(orders)
    .where(
      and(eq(orders.shopId, shopId), gte(orders.businessDate, from), lte(orders.businessDate, to))
    )
    .groupBy(orders.status);
  const summary: DaySummary = { completed: 0, pending: 0, cancelled: 0, revenue: 0, pendingAmount: 0 };
  for (const r of rows) {
    summary[r.status] = r.n;
    if (r.status === "completed") summary.revenue = Number(r.total ?? 0);
    if (r.status === "pending") summary.pendingAmount = Number(r.total ?? 0);
  }
  return summary;
}
