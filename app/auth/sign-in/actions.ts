"use server";

import { redirect } from "next/navigation";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { shops, users } from "@/db/schema";
import { signInSchema } from "@/components/auth/schema";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { createSession } from "@/server/auth/session";
import { routes } from "@/utils/routes";
import { validateForm } from "@/utils/validation";

export interface SignInState {
  error?: string;
  fieldErrors?: Record<string, string>;
}

// Compared against when the email does not exist, so both branches cost the same.
let dummyHash: string | undefined;

/**
 * One sign-in page for the whole platform: emails are unique across every shop, so the email
 * alone says whose account it is and which shop it opens. There is nothing to pick.
 */
export async function signInAction(
  _previous: SignInState,
  formData: FormData
): Promise<SignInState> {
  const values = {
    email: String(formData.get("email") ?? "").trim().toLowerCase(),
    password: String(formData.get("password") ?? ""),
  };
  const next = String(formData.get("next") ?? "");

  const fieldErrors = await validateForm(signInSchema, values);
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors };

  const user = await getDb().query.users.findFirst({
    where: sql`lower(${users.email}) = ${values.email}`,
  });

  dummyHash ??= await hashPassword("firebun-dummy-password");
  const passwordOk = await verifyPassword(values.password, user?.passwordHash ?? dummyHash);

  if (!user || !user.isActive || !passwordOk) {
    return { error: "Wrong email or password." };
  }

  // Said plainly rather than as "wrong password": it is only reached with the right one, and
  // the people of a suspended shop need to know to call the platform, not to reset passwords.
  if (user.shopId !== null) {
    const shop = await getDb().query.shops.findFirst({
      where: eq(shops.id, user.shopId),
      columns: { status: true },
    });
    if (shop?.status === "pending") {
      return { error: "Your shop is waiting for approval. You can sign in as soon as it is approved." };
    }
    if (shop?.status !== "active") {
      return { error: "This shop's account is suspended. Contact the platform owner to restore it." };
    }
  }

  await createSession(user);
  redirect(isSafeRedirect(next, user.role) ? next : routes.ui.homeFor(user.role));
}

/**
 * A same-site path the user's role can actually open: the super admin only works under
 * /platform and shop accounts never do, so a `next` left over from someone else's session
 * cannot bounce them through a redirect.
 */
function isSafeRedirect(path: string, role: string): boolean {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return false;
  if (path === "/auth" || path.startsWith("/auth/")) return false;
  const isPlatformPath = path === routes.ui.platform || path.startsWith(`${routes.ui.platform}/`);
  return role === "super_admin" ? isPlatformPath : !isPlatformPath;
}
