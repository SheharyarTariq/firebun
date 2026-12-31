import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb, type DbOrTx } from "@/db";
import { settings, shops, users, SHOP_STATUSES, type ShopStatus } from "@/db/schema";
import { trustedShopId, type ShopId } from "@/server/auth/shop";
import { ServiceError } from "@/server/errors";
import { createUser, resetUserPassword, updateUser } from "@/server/users/service";

/**
 * What the super admin may change: which shops exist, whether they are open, and who their
 * admins are. Never a shop's menu, stock, orders or staff — its admins run those, and a
 * shop's staff are created by its admins from /users.
 *
 * Shop ids arrive from the URL, so every function resolves the shop first and only then
 * brands it as a `ShopId` for the shop-scoped user functions it reuses.
 */

export interface CreateShopInput {
  shopName: string;
  phone?: string;
  adminName: string;
  adminEmail: string;
  adminPassword: string;
}

async function findShop(db: DbOrTx, id: number): Promise<ShopId> {
  if (!Number.isInteger(id) || id <= 0) throw new ServiceError("Shop not found.");
  const [shop] = await db.select({ id: shops.id }).from(shops).where(eq(shops.id, id));
  if (!shop) throw new ServiceError("Shop not found.");
  return trustedShopId(shop.id);
}

/** An admin of this shop, or "not found" — the platform manages admins only. */
async function findShopAdmin(shopId: ShopId, userId: number): Promise<void> {
  const [row] = await getDb()
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, userId), eq(users.shopId, shopId), eq(users.role, "admin")));
  if (!row) throw new ServiceError("Admin not found.");
}

/**
 * The shop, its settings row and its first admin, all or nothing. The shop starts empty —
 * no menu, no stock — and its admin signs in on the normal sign-in page with this email.
 */
export async function createShop(input: CreateShopInput): Promise<{ id: number }> {
  const shopName = input.shopName.trim();
  if (!shopName) throw new ServiceError("Enter the shop's name.", { shopName: "Required" });

  return getDb().transaction(async (tx) => {
    const [shop] = await tx.insert(shops).values({}).returning({ id: shops.id });
    await tx.insert(settings).values({
      shopId: shop.id,
      shopName,
      phone: input.phone?.trim() || null,
      receiptFooter: `Thank you for choosing ${shopName}!`,
    });
    try {
      await createUser(
        trustedShopId(shop.id),
        { name: input.adminName, email: input.adminEmail, password: input.adminPassword, role: "admin" },
        tx
      );
    } catch (error) {
      // createUser names the field `email`; the form calls it `adminEmail`.
      if (error instanceof ServiceError && error.fieldErrors?.email) {
        throw new ServiceError(error.message, { adminEmail: error.fieldErrors.email });
      }
      throw error;
    }
    return shop;
  });
}

/**
 * Suspending locks everyone in the shop out at once: sessions are checked against the shop's
 * status on every request (`loadSessionUser`), and sign-in refuses them. Nothing is deleted.
 */
export async function setShopStatus(id: number, status: ShopStatus): Promise<void> {
  if (!SHOP_STATUSES.includes(status)) throw new ServiceError("Unknown status.");
  const shopId = await findShop(getDb(), id);
  await getDb().update(shops).set({ status }).where(eq(shops.id, shopId));
}

export async function addShopAdmin(
  id: number,
  input: { name: string; email: string; password: string }
): Promise<{ id: number }> {
  const shopId = await findShop(getDb(), id);
  return createUser(shopId, { ...input, role: "admin" });
}

export async function resetShopAdminPassword(id: number, userId: number, password: string): Promise<void> {
  const shopId = await findShop(getDb(), id);
  await findShopAdmin(shopId, userId);
  await resetUserPassword(shopId, userId, password);
}

/** The shop keeps at least one active admin (`updateUser`); to close it, suspend it instead. */
export async function setShopAdminActive(
  id: number,
  userId: number,
  isActive: boolean,
  actorId: number
): Promise<void> {
  const shopId = await findShop(getDb(), id);
  await findShopAdmin(shopId, userId);
  await updateUser(shopId, userId, { isActive }, actorId);
}
