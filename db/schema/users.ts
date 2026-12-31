import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "./_columns";
import { shops } from "./shops";

/**
 * `admin` and `staff` belong to one shop. `super_admin` runs the platform: creates shops and
 * their admins and reads every shop's figures, but belongs to no shop and cannot open a
 * shop's own screens.
 */
export const USER_ROLES = ["admin", "staff", "super_admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];
/** The roles a shop's own people can have; a shop admin can only ever grant these. */
export const SHOP_ROLES = ["admin", "staff"] as const;
export type ShopRole = (typeof SHOP_ROLES)[number];

export const users = pgTable(
  "users",
  {
    id: id(),
    /** Null exactly for `super_admin` (enforced by `users_shop_role_check`). */
    shopId: integer().references(() => shops.id, { onDelete: "restrict" }),
    name: text().notNull(),
    /**
     * Sign-in identifier; stored lower-case and unique across the whole platform, so the
     * email alone decides which shop someone lands in — there is no shop to pick.
     */
    email: text().notNull(),
    passwordHash: text().notNull(),
    role: text({ enum: USER_ROLES }).notNull().default("staff"),
    isActive: boolean().notNull().default(true),
    /** Bumped on deactivation / password change to invalidate existing session cookies. */
    tokenVersion: integer().notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("users_email_lower_idx").on(sql`lower(${t.email})`),
    index("users_shop_idx").on(t.shopId),
    check("users_role_check", sql`${t.role} in ('admin', 'staff', 'super_admin')`),
    check(
      "users_shop_role_check",
      sql`(${t.role} = 'super_admin') = (${t.shopId} is null)`
    ),
  ]
).enableRLS();

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
