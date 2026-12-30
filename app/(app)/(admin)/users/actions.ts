"use server";

import { revalidatePath } from "next/cache";
import {
  createUserSchema,
  resetPasswordSchema,
  type CreateUserFormInput,
  type ResetPasswordFormInput,
} from "@/components/users/schema";
import type { ShopRole } from "@/db/schema/users";
import { requireShopAdmin } from "@/server/auth/dal";
import { runAction, validatedAction } from "@/server/run-action";
import { createUser, deleteUser, resetUserPassword, updateUser } from "@/server/users/service";
import type { ActionResult } from "@/utils/action-result";
import { routes } from "@/utils/routes";

export async function createUserAction(
  input: CreateUserFormInput
): Promise<ActionResult<{ id: number }>> {
  const actor = await requireShopAdmin();
  return validatedAction(createUserSchema, input, async () => {
    const row = await createUser(actor.shopId, input);
    revalidatePath(routes.ui.users);
    return row;
  });
}

export async function updateUserAction(
  id: number,
  input: { name?: string; role?: ShopRole; isActive?: boolean }
): Promise<ActionResult<void>> {
  const actor = await requireShopAdmin();
  // The role comes straight from the browser: updateUser accepts only admin or staff, so a
  // shop admin cannot promote anyone to super admin by calling this directly.
  return runAction(async () => {
    await updateUser(actor.shopId, id, input, actor.id);
    revalidatePath(routes.ui.users);
  });
}

export async function resetUserPasswordAction(
  id: number,
  input: ResetPasswordFormInput
): Promise<ActionResult<void>> {
  const actor = await requireShopAdmin();
  return validatedAction(resetPasswordSchema, input, async () => {
    await resetUserPassword(actor.shopId, id, input.password);
  });
}

export async function deleteUserAction(id: number): Promise<ActionResult<void>> {
  const actor = await requireShopAdmin();
  return runAction(async () => {
    await deleteUser(actor.shopId, id, actor.id);
    revalidatePath(routes.ui.users);
  });
}
