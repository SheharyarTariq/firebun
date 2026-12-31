import "server-only";
import { and, count, eq, sql } from "drizzle-orm";
import { getDb, type DbOrTx } from "@/db";
import {
  expenses,
  inventoryPurchases,
  orders,
  settings,
  SHOP_ROLES,
  stockMovements,
  users,
  type ShopRole,
  type User,
} from "@/db/schema";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import type { ShopId } from "@/server/auth/shop";
import { ServiceError } from "@/server/errors";
import { titleCaseName } from "@/utils/helper";

/**
 * A shop's own accounts. Every function here is scoped to one shop: an admin manages only
 * their shop's people, and can only ever grant `admin` or `staff` — never `super_admin`,
 * which exists only through the seed. The platform area reuses these for a shop's admins.
 */
export interface CreateUserInput {
  name: string;
  email: string;
  password: string;
  role: ShopRole;
}

export interface UpdateUserInput {
  name?: string;
  role?: ShopRole;
  isActive?: boolean;
}

/** The role check the database would also make, but with a message instead of a crash. */
function assertShopRole(role: unknown): asserts role is ShopRole {
  if (!SHOP_ROLES.includes(role as ShopRole)) {
    throw new ServiceError("Choose Admin or Staff.", { role: "Invalid" });
  }
}

async function activeAdminCount(tx: DbOrTx, shopId: ShopId): Promise<number> {
  const [{ n }] = await tx
    .select({ n: count() })
    .from(users)
    .where(and(eq(users.shopId, shopId), eq(users.role, "admin"), eq(users.isActive, true)));
  return n;
}

/** `db` lets the platform create a shop and its first admin in one transaction. */
export async function createUser(
  shopId: ShopId,
  input: CreateUserInput,
  db: DbOrTx = getDb()
): Promise<{ id: number }> {
  assertShopRole(input.role);
  const email = input.email.trim().toLowerCase();

  // Emails are unique across the platform: the email alone decides which shop a person
  // signs in to.
  const existing = await db.query.users.findFirst({
    where: sql`lower(${users.email}) = ${email}`,
    columns: { id: true },
  });
  if (existing) {
    throw new ServiceError("An account with this email already exists.", {
      email: "Already in use",
    });
  }

  const [row] = await db
    .insert(users)
    .values({
      shopId,
      name: titleCaseName(input.name),
      email,
      passwordHash: await hashPassword(input.password),
      role: input.role,
    })
    .returning({ id: users.id });
  return row;
}

/**
 * Rules: you cannot deactivate or demote yourself, and the shop must always keep at
 * least one active admin. Deactivating or changing a role signs that user out everywhere.
 */
export async function updateUser(
  shopId: ShopId,
  id: number,
  input: UpdateUserInput,
  actorId: number
): Promise<void> {
  if (input.role !== undefined) assertShopRole(input.role);
  await getDb().transaction(async (tx) => {
    const [target] = await tx
      .select()
      .from(users)
      .where(and(eq(users.id, id), eq(users.shopId, shopId)))
      .for("update");
    if (!target) throw new ServiceError("User not found.");

    const roleChanges = input.role !== undefined && input.role !== target.role;
    const deactivates = input.isActive === false && target.isActive;

    if (id === actorId && (roleChanges || deactivates)) {
      throw new ServiceError("You cannot deactivate or change the role of your own account.");
    }

    const losesAdmin =
      target.role === "admin" &&
      target.isActive &&
      ((roleChanges && input.role !== "admin") || deactivates);
    if (losesAdmin && (await activeAdminCount(tx, shopId)) <= 1) {
      throw new ServiceError("There must be at least one active admin.");
    }

    await tx
      .update(users)
      .set({
        ...(input.name !== undefined && { name: titleCaseName(input.name) }),
        ...(input.role !== undefined && { role: input.role }),
        ...(input.isActive !== undefined && { isActive: input.isActive }),
        ...((roleChanges || deactivates) && {
          tokenVersion: sql`${users.tokenVersion} + 1`,
        }),
        updatedAt: new Date(),
      })
      .where(eq(users.id, id));
  });
}

/**
 * Deletes an account that never did anything. As soon as a user has placed an order,
 * recorded a purchase, counted stock or added an expense, that history points at them and
 * the account is deactivated instead.
 */
export async function deleteUser(shopId: ShopId, id: number, actorId: number): Promise<void> {
  if (id === actorId) throw new ServiceError("You cannot delete your own account.");
  await getDb().transaction(async (tx) => {
    const [target] = await tx
      .select()
      .from(users)
      .where(and(eq(users.id, id), eq(users.shopId, shopId)))
      .for("update");
    if (!target) throw new ServiceError("User not found.");

    const [row] = await tx
      .select({
        orders: sql<number>`(select count(*) from ${orders} where ${orders.createdBy} = ${id} or ${orders.cancelledBy} = ${id})`,
        purchases: sql<number>`(select count(*) from ${inventoryPurchases} where ${inventoryPurchases.createdBy} = ${id} or ${inventoryPurchases.voidedBy} = ${id})`,
        movements: sql<number>`(select count(*) from ${stockMovements} where ${stockMovements.createdBy} = ${id})`,
        expenses: sql<number>`(select count(*) from ${expenses} where ${expenses.createdBy} = ${id} or ${expenses.updatedBy} = ${id})`,
        settings: sql<number>`(select count(*) from ${settings} where ${settings.updatedBy} = ${id})`,
      })
      .from(users)
      .where(eq(users.id, id));
    const used = Object.values(row).reduce((n, v) => n + Number(v), 0);
    if (used > 0) {
      throw new ServiceError(`${target.name} has records in the app (orders, stock or expenses), so the account cannot be deleted. Deactivate it instead.`);
    }

    if (target.role === "admin" && target.isActive && (await activeAdminCount(tx, shopId)) <= 1) {
      throw new ServiceError("There must be at least one active admin.");
    }

    await tx.delete(users).where(eq(users.id, id));
  });
}

/** Admin sets a new password for someone else; their other sessions are signed out. */
export async function resetUserPassword(
  shopId: ShopId,
  id: number,
  password: string
): Promise<void> {
  const [row] = await getDb()
    .update(users)
    .set({
      passwordHash: await hashPassword(password),
      tokenVersion: sql`${users.tokenVersion} + 1`,
      updatedAt: new Date(),
    })
    .where(and(eq(users.id, id), eq(users.shopId, shopId)))
    .returning({ id: users.id });
  if (!row) throw new ServiceError("User not found.");
}

/** A signed-in user changes their own password. Returns the row for re-issuing the session. */
export async function changeOwnPassword(
  userId: number,
  currentPassword: string,
  newPassword: string
): Promise<User> {
  const db = getDb();
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user || !user.isActive) throw new ServiceError("Account not found.");

  if (!(await verifyPassword(currentPassword, user.passwordHash))) {
    throw new ServiceError("Current password is wrong.", {
      currentPassword: "Wrong password",
    });
  }

  const [updated] = await db
    .update(users)
    .set({
      passwordHash: await hashPassword(newPassword),
      tokenVersion: sql`${users.tokenVersion} + 1`,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning();
  return updated;
}
