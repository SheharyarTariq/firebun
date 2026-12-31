"use server";

import { createHmac } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { registerSchema, type RegisterFormInput } from "@/components/auth/schema";
import { env } from "@/server/env";
import { registerShop } from "@/server/platform/service";
import { validatedAction } from "@/server/run-action";
import { ok, type ActionResult } from "@/utils/action-result";
import { routes } from "@/utils/routes";

/** The sender's address, scrambled with the app's secret so the database never holds it. */
async function sender(): Promise<string | null> {
  const list = await headers();
  // Set by Vercel itself, so a script cannot make one up.
  const address = list.get("x-real-ip") ?? list.get("x-forwarded-for")?.split(",")[0]?.trim();
  return address ? createHmac("sha256", env.authSecret).update(address).digest("hex").slice(0, 32) : null;
}

/**
 * Public: the one action that needs no session. It can only create a shop that waits for the
 * super admin (`pending`), whose people cannot sign in; the status is never taken from input.
 */
export async function registerShopAction(input: RegisterFormInput): Promise<ActionResult<void>> {
  // A script fell for the hidden field. Tell it that it worked, so it does not try again.
  if (input?.website) return ok(undefined);
  return validatedAction(registerSchema, input, async () => {
    const { shopName, city, area, phone, adminName, adminEmail, adminPassword } = input;
    await registerShop({ shopName, city, area, phone, adminName, adminEmail, adminPassword }, await sender());
    revalidatePath(routes.ui.platform);
  });
}
