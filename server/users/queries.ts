import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import type { ShopId } from "@/server/auth/shop";

/** A shop's own accounts (admins and staff). */
export async function listUsers(shopId: ShopId) {
  return getDb()
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      isActive: users.isActive,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.shopId, shopId))
    .orderBy(desc(users.isActive), asc(users.name));
}

export type UserRow = Awaited<ReturnType<typeof listUsers>>[number];
