import "server-only";
import { and, asc, count, desc, eq, gte, isNull, lte, max, ne, sql, sum } from "drizzle-orm";
import { getDb } from "@/db";
import {
  expenses,
  inventoryItems,
  inventoryPurchases,
  orders,
  settings,
  shops,
  stockMovements,
  users,
  type ShopStatus,
} from "@/db/schema";
import { trustedShopId, type ShopId } from "@/server/auth/shop";
import { orderCostRows } from "@/server/finance/queries";
import { businessDateFor, type DateRange } from "@/utils/helper";

/**
 * The super admin's read-only view across shops. Money is counted exactly as a shop's own
 * Finance screen counts it (`server/finance/queries.ts`): income is completed orders, spend is
 * non-voided purchases plus expenses, ingredient cost comes from the sale movements' cost
 * snapshots. Everything here groups by `shop_id`, so one query covers every shop.
 *
 * Nothing in this module writes; the platform cannot change a shop's orders, menu or stock.
 */

const n = (v: string | number | null | undefined) => Number(v ?? 0);

/** The cutoff every shop starts with. Shops may move theirs; the overview uses one calendar. */
const PLATFORM_CUTOFF_HOUR = 4;

export function getPlatformToday(): string {
  return businessDateFor(new Date(), PLATFORM_CUTOFF_HOUR);
}

export interface ShopOverviewRow {
  id: number;
  name: string;
  status: ShopStatus;
  city: string | null;
  area: string | null;
  createdAt: Date;
  admins: number;
  staff: number;
  /** When the shop last rang anything up, any day; null if it never has. */
  lastOrderAt: Date | null;
  orders: number;
  income: number;
  pendingAmount: number;
  purchases: number;
  expenses: number;
  ingredientCost: number;
  /** Income − ingredient cost − expenses, as on the shop's Finance screen. */
  profit: number;
}

/** One row per shop with its figures for `range`, newest shop last. */
export async function listShopsOverview(range: DateRange): Promise<ShopOverviewRow[]> {
  const db = getDb();
  const ordersInRange = and(gte(orders.businessDate, range.from), lte(orders.businessDate, range.to));
  const completed = and(ordersInRange, eq(orders.status, "completed"));

  const [shopRows, people, lastOrders, sales, pending, purchaseRows, expenseRows, cogsRows] = await Promise.all([
    db
      .select({
        id: shops.id,
        status: shops.status,
        createdAt: shops.createdAt,
        name: settings.shopName,
        city: settings.city,
        area: settings.area,
      })
      .from(shops)
      .leftJoin(settings, eq(settings.shopId, shops.id))
      // A shop waiting for approval has no figures; it is listed by `listWaitingShops`.
      .where(ne(shops.status, "pending"))
      .orderBy(asc(shops.id)),
    db
      .select({
        shopId: users.shopId,
        admins: sql<number>`count(*) filter (where ${users.role} = 'admin')::int`,
        staff: sql<number>`count(*) filter (where ${users.role} = 'staff')::int`,
      })
      .from(users)
      .where(eq(users.isActive, true))
      .groupBy(users.shopId),
    db.select({ shopId: orders.shopId, at: max(orders.createdAt) }).from(orders).groupBy(orders.shopId),
    db
      .select({ shopId: orders.shopId, orders: count(), income: sum(orders.total) })
      .from(orders)
      .where(completed)
      .groupBy(orders.shopId),
    db
      .select({ shopId: orders.shopId, amount: sum(orders.total) })
      .from(orders)
      .where(and(ordersInRange, eq(orders.status, "pending")))
      .groupBy(orders.shopId),
    db
      .select({ shopId: inventoryPurchases.shopId, total: sum(inventoryPurchases.totalCost) })
      .from(inventoryPurchases)
      .where(
        and(
          gte(inventoryPurchases.purchaseDate, range.from),
          lte(inventoryPurchases.purchaseDate, range.to),
          isNull(inventoryPurchases.voidedAt)
        )
      )
      .groupBy(inventoryPurchases.shopId),
    db
      .select({ shopId: expenses.shopId, total: sum(expenses.amount) })
      .from(expenses)
      .where(and(gte(expenses.expenseDate, range.from), lte(expenses.expenseDate, range.to)))
      .groupBy(expenses.shopId),
    db
      .select({
        shopId: orders.shopId,
        cost: sql<string>`coalesce(sum(-${stockMovements.quantityDelta} * coalesce(${stockMovements.unitCost}, 0)), 0)`,
      })
      .from(stockMovements)
      .innerJoin(
        orders,
        and(
          eq(stockMovements.referenceType, "order"),
          eq(stockMovements.referenceId, orders.id),
          eq(stockMovements.shopId, orders.shopId)
        )
      )
      .where(and(completed, orderCostRows))
      .groupBy(orders.shopId),
  ]);

  const byShop = <T extends { shopId: number | null }>(rows: T[]) => new Map(rows.map((r) => [r.shopId, r]));
  const peopleBy = byShop(people);
  const lastBy = byShop(lastOrders);
  const salesBy = byShop(sales);
  const pendingBy = byShop(pending);
  const purchasesBy = byShop(purchaseRows);
  const expensesBy = byShop(expenseRows);
  const cogsBy = byShop(cogsRows);

  return shopRows.map((shop) => {
    const income = n(salesBy.get(shop.id)?.income);
    const ingredientCost = n(cogsBy.get(shop.id)?.cost);
    const spentOnExpenses = n(expensesBy.get(shop.id)?.total);
    return {
      id: shop.id,
      name: shop.name ?? `Shop ${shop.id}`,
      status: shop.status,
      city: shop.city,
      area: shop.area,
      createdAt: shop.createdAt,
      admins: peopleBy.get(shop.id)?.admins ?? 0,
      staff: peopleBy.get(shop.id)?.staff ?? 0,
      lastOrderAt: lastBy.get(shop.id)?.at ?? null,
      orders: salesBy.get(shop.id)?.orders ?? 0,
      income,
      pendingAmount: n(pendingBy.get(shop.id)?.amount),
      purchases: n(purchasesBy.get(shop.id)?.total),
      expenses: spentOnExpenses,
      ingredientCost,
      profit: income - ingredientCost - spentOnExpenses,
    };
  });
}

/** Shops that registered themselves and wait for a yes, longest waiting first. */
export async function listWaitingShops() {
  return getDb()
    .selectDistinctOn([shops.createdAt, shops.id], {
      id: shops.id,
      name: settings.shopName,
      phone: settings.phone,
      city: settings.city,
      area: settings.area,
      createdAt: shops.createdAt,
      adminName: users.name,
      adminEmail: users.email,
    })
    .from(shops)
    .innerJoin(settings, eq(settings.shopId, shops.id))
    .innerJoin(users, eq(users.shopId, shops.id))
    .where(eq(shops.status, "pending"))
    .orderBy(asc(shops.createdAt), asc(shops.id), asc(users.id));
}

export type WaitingShop = Awaited<ReturnType<typeof listWaitingShops>>[number];

export interface PlatformShop {
  /** Branded only after the shop was found, so the shop-scoped queries can take it. */
  shopId: ShopId;
  name: string;
  status: ShopStatus;
  createdAt: Date;
  phone: string | null;
  address: string | null;
  city: string | null;
  area: string | null;
  admins: { id: number; name: string; email: string; isActive: boolean; createdAt: Date }[];
  staffCount: number;
}

/**
 * One shop for the super admin, or null when the id names no shop. The id comes from the URL;
 * it is branded as a `ShopId` only here, after the row is found — that is what lets the shop's
 * own read-only queries (`getFinanceReport`, …) run for the platform.
 */
export async function getPlatformShop(id: number): Promise<PlatformShop | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const db = getDb();
  const [shop] = await db
    .select({
      id: shops.id,
      status: shops.status,
      createdAt: shops.createdAt,
      name: settings.shopName,
      phone: settings.phone,
      address: settings.address,
      city: settings.city,
      area: settings.area,
    })
    .from(shops)
    .leftJoin(settings, eq(settings.shopId, shops.id))
    .where(eq(shops.id, id));
  if (!shop) return null;

  const [admins, [staff]] = await Promise.all([
    db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        isActive: users.isActive,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(and(eq(users.shopId, shop.id), eq(users.role, "admin")))
      .orderBy(desc(users.isActive), asc(users.name)),
    db
      .select({ n: count() })
      .from(users)
      .where(and(eq(users.shopId, shop.id), eq(users.role, "staff"), eq(users.isActive, true))),
  ]);

  return {
    shopId: trustedShopId(shop.id),
    name: shop.name ?? `Shop ${shop.id}`,
    status: shop.status,
    createdAt: shop.createdAt,
    phone: shop.phone,
    address: shop.address,
    city: shop.city,
    area: shop.area,
    admins,
    staffCount: staff?.n ?? 0,
  };
}

export interface IngredientPurchase {
  itemId: number;
  name: string;
  baseUnit: "g" | "ml" | "pcs";
  /** Bought in the period, in base units. */
  quantity: number;
  total: number;
  purchases: number;
  /** total ÷ quantity, per base unit. */
  averageUnitCost: number;
  suppliers: string[];
}

/** What a shop bought in the period, one row per ingredient, biggest spend first. */
export async function getPurchasesByIngredient(shopId: ShopId, range: DateRange): Promise<IngredientPurchase[]> {
  const rows = await getDb()
    .select({
      itemId: inventoryItems.id,
      name: inventoryItems.name,
      baseUnit: inventoryItems.baseUnit,
      quantity: sum(inventoryPurchases.quantityBase),
      total: sum(inventoryPurchases.totalCost),
      purchases: count(),
      suppliers: sql<string[] | null>`array_remove(array_agg(distinct nullif(trim(${inventoryPurchases.supplier}), '')), null)`,
    })
    .from(inventoryPurchases)
    .innerJoin(
      inventoryItems,
      and(eq(inventoryItems.id, inventoryPurchases.inventoryItemId), eq(inventoryItems.shopId, inventoryPurchases.shopId))
    )
    .where(
      and(
        eq(inventoryPurchases.shopId, shopId),
        gte(inventoryPurchases.purchaseDate, range.from),
        lte(inventoryPurchases.purchaseDate, range.to),
        isNull(inventoryPurchases.voidedAt)
      )
    )
    .groupBy(inventoryItems.id, inventoryItems.name, inventoryItems.baseUnit)
    .orderBy(desc(sum(inventoryPurchases.totalCost)), asc(inventoryItems.name));

  return rows.map((r) => {
    const quantity = n(r.quantity);
    const total = n(r.total);
    return {
      itemId: r.itemId,
      name: r.name,
      baseUnit: r.baseUnit,
      quantity,
      total,
      purchases: r.purchases,
      averageUnitCost: quantity > 0 ? total / quantity : 0,
      suppliers: r.suppliers ?? [],
    };
  });
}
