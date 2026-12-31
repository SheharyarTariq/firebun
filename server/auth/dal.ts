import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { shops, users, type ShopRole, type UserRole } from "@/db/schema";
import { routes } from "@/utils/routes";
import { SESSION_COOKIE } from "./constants";
import { verifySessionToken, type SessionPayload } from "./jwt";
import { trustedShopId, type ShopId } from "./shop";

/**
 * Data Access Layer for auth. `proxy.ts` only does an optimistic cookie check; these
 * functions are the real guard and must be called in every page, layout that needs the
 * user, Server Action and Route Handler.
 *
 * Shop screens and their actions use `requireShopUser` / `requireShopAdmin`, which return
 * the user with a branded `shopId` that every query takes (see `./shop.ts`). The platform
 * area uses `requireSuperAdmin`.
 */

export interface CurrentUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  /** Null exactly for the super admin. */
  shopId: number | null;
}

/** An admin or staff member of one shop, as the shop's screens and services see them. */
export interface ShopUser extends Omit<CurrentUser, "role" | "shopId"> {
  role: ShopRole;
  shopId: ShopId;
}

export interface SuperAdmin extends Omit<CurrentUser, "role" | "shopId"> {
  role: "super_admin";
  shopId: null;
}

/** The decoded session cookie, or null. Memoised per request. */
export const getSession = cache(async (): Promise<SessionPayload | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return verifySessionToken(token);
});

/** Redirects to sign-in when there is no valid session. */
export const verifySession = cache(async (): Promise<SessionPayload> => {
  const session = await getSession();
  if (!session) redirect(routes.ui.signIn);
  return session;
});

/**
 * The signed-in user, re-checked against the database: the account must be active, the
 * session not revoked (token_version), and their shop not suspended. Null when any of that
 * fails. No redirects, so Route Handlers can answer 401 instead.
 */
export const loadSessionUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await getSession();
  if (!session) return null;
  const [user] = await getDb()
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      shopId: users.shopId,
      isActive: users.isActive,
      tokenVersion: users.tokenVersion,
      shopStatus: shops.status,
    })
    .from(users)
    .leftJoin(shops, eq(shops.id, users.shopId))
    .where(eq(users.id, Number(session.sub)));

  if (!user || !user.isActive || user.tokenVersion !== session.tv) return null;
  if (user.shopId !== null && user.shopStatus !== "active") return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    shopId: user.shopId,
  };
});

/**
 * Loads the user and re-checks the session (see `loadSessionUser`). Invalid sessions go
 * through the sign-out route, which clears the cookie — redirecting straight to sign-in
 * would loop through the proxy.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser> => {
  await verifySession();
  const user = await loadSessionUser();
  if (!user) redirect(routes.ui.signOut);
  return user;
});

/** `user` narrowed to a shop member, or null for the super admin. */
export function asShopUser(user: CurrentUser): ShopUser | null {
  if (user.role === "super_admin" || user.shopId === null) return null;
  return { ...user, role: user.role, shopId: trustedShopId(user.shopId) };
}

/** Shop screens and actions (admin and staff). The super admin is sent to the platform. */
export const requireShopUser = cache(async (): Promise<ShopUser> => {
  const shopUser = asShopUser(await getCurrentUser());
  if (!shopUser) redirect(routes.ui.platform);
  return shopUser;
});

/** A shop's admin-only pages and actions. Staff are sent back to the counter. */
export const requireShopAdmin = cache(async (): Promise<ShopUser> => {
  const user = await requireShopUser();
  if (user.role !== "admin") redirect(routes.ui.pos);
  return user;
});

/** The platform area. Everyone else is sent to their own home. */
export const requireSuperAdmin = cache(async (): Promise<SuperAdmin> => {
  const user = await getCurrentUser();
  if (user.role !== "super_admin") redirect(routes.ui.homeFor(user.role));
  return { ...user, role: "super_admin", shopId: null };
});
