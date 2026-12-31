import "server-only";
import { and, count, eq, sql } from "drizzle-orm";
import { getDb, type DbOrTx } from "@/db";
import { settings, shops, users, SHOP_STATUSES, type ShopStatus } from "@/db/schema";
import { trustedShopId, type ShopId } from "@/server/auth/shop";
import { ServiceError } from "@/server/errors";
import { capsName } from "@/utils/helper";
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
  city?: string;
  area?: string;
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
  return insertShop(input, "active", null);
}

/**
 * A shop signing itself up: the same, but nobody can sign in to it until the super admin
 * approves it. `from` identifies the sender (never the plain address) so one cannot fill the queue.
 */
export async function registerShop(input: CreateShopInput, from: string | null): Promise<{ id: number }> {
  return insertShop(input, "pending", from);
}

async function insertShop(input: CreateShopInput, status: ShopStatus, from: string | null): Promise<{ id: number }> {
  const shopName = input.shopName.trim();
  if (!shopName) throw new ServiceError("Enter the shop's name.", { shopName: "Required" });

  return getDb().transaction(async (tx) => {
    if (status === "pending") await assertRoomToWait(tx, from);
    const [shop] = await tx.insert(shops).values({ status, registeredFrom: from }).returning({ id: shops.id });
    await tx.insert(settings).values({
      shopId: shop.id,
      shopName,
      phone: input.phone?.trim() || null,
      city: capsName(input.city ?? "") || null,
      area: capsName(input.area ?? "") || null,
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

/** More shops than this waiting means nobody is approving them, or a script is registering them. */
const MAX_WAITING_SHOPS = 50;
/** Phones on one mobile network can share an address, so a few are normal; dozens are a script. */
const MAX_WAITING_PER_SENDER = 5;

async function assertRoomToWait(tx: DbOrTx, from: string | null): Promise<void> {
  // One at a time, or fifty requests at once would each count forty-nine.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('shops:waiting'))`);
  const [{ n }] = await tx.select({ n: count() }).from(shops).where(eq(shops.status, "pending"));
  if (n >= MAX_WAITING_SHOPS) {
    throw new ServiceError("We cannot take new shops right now. Please try again in a few days.");
  }
  if (from === null) return;
  const [{ mine }] = await tx
    .select({ mine: count() })
    .from(shops)
    .where(and(eq(shops.status, "pending"), eq(shops.registeredFrom, from)));
  if (mine >= MAX_WAITING_PER_SENDER) {
    throw new ServiceError("Several shops registered from here are still waiting for approval. Please try again once they are approved.");
  }
}

/**
 * Turns down a shop that registered itself: the shop, its settings and its admin go, so the
 * email can be used again. Only while it waits — a shop that was ever approved has history,
 * and closing it means suspending it. Nobody could sign in, so it owns nothing else; if it
 * somehow did, the foreign keys refuse the delete.
 */
export async function rejectShop(id: number): Promise<void> {
  await getDb().transaction(async (tx) => {
    const shopId = await findShop(tx, id);
    const [shop] = await tx.select({ status: shops.status }).from(shops).where(eq(shops.id, shopId)).for("update");
    if (shop?.status !== "pending") throw new ServiceError("This shop is no longer waiting. Suspend it instead.");
    await tx.delete(settings).where(eq(settings.shopId, shopId));
    await tx.delete(users).where(eq(users.shopId, shopId));
    await tx.delete(shops).where(eq(shops.id, shopId));
  });
}

/**
 * Suspending locks everyone in the shop out at once: sessions are checked against the shop's
 * status on every request (`loadSessionUser`), and sign-in refuses them. Nothing is deleted.
 */
export async function setShopStatus(id: number, status: ShopStatus): Promise<void> {
  // Waiting is where a shop starts; nothing goes back to it.
  if (!SHOP_STATUSES.includes(status) || status === "pending") throw new ServiceError("Unknown status.");
  const shopId = await findShop(getDb(), id);
  const updated = await getDb().update(shops).set({ status, registeredFrom: null }).where(eq(shops.id, shopId)).returning({ id: shops.id });
  // Rejected on another phone between the two statements.
  if (updated.length === 0) throw new ServiceError("Shop not found.");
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
