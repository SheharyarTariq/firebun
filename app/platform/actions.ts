"use server";

import { revalidatePath } from "next/cache";
import {
  createShopSchema,
  shopAdminSchema,
  type CreateShopFormInput,
  type ShopAdminFormInput,
} from "@/components/platform/schema";
import { resetPasswordSchema, type ResetPasswordFormInput } from "@/components/users/schema";
import type { ShopStatus } from "@/db/schema";
import { requireSuperAdmin } from "@/server/auth/dal";
import {
  addShopAdmin,
  createShop,
  resetShopAdminPassword,
  setShopAdminActive,
  setShopStatus,
} from "@/server/platform/service";
import { runAction, validatedAction } from "@/server/run-action";
import type { ActionResult } from "@/utils/action-result";
import { routes } from "@/utils/routes";

/** The platform list and the shop's page both show what these change. */
function revalidatePlatform(shopId?: number) {
  revalidatePath(routes.ui.platform);
  if (shopId) revalidatePath(routes.ui.platformShop(shopId));
}

export async function createShopAction(input: CreateShopFormInput): Promise<ActionResult<{ id: number }>> {
  await requireSuperAdmin();
  return validatedAction(createShopSchema, input, async () => {
    const shop = await createShop(input);
    revalidatePlatform();
    return shop;
  });
}

export async function setShopStatusAction(shopId: number, status: ShopStatus): Promise<ActionResult<void>> {
  await requireSuperAdmin();
  return runAction(async () => {
    await setShopStatus(shopId, status);
    revalidatePlatform(shopId);
  });
}

export async function addShopAdminAction(
  shopId: number,
  input: ShopAdminFormInput
): Promise<ActionResult<{ id: number }>> {
  await requireSuperAdmin();
  return validatedAction(shopAdminSchema, input, async () => {
    const row = await addShopAdmin(shopId, input);
    revalidatePlatform(shopId);
    return row;
  });
}

export async function resetShopAdminPasswordAction(
  shopId: number,
  userId: number,
  input: ResetPasswordFormInput
): Promise<ActionResult<void>> {
  await requireSuperAdmin();
  return validatedAction(resetPasswordSchema, input, async () => {
    await resetShopAdminPassword(shopId, userId, input.password);
  });
}

export async function setShopAdminActiveAction(
  shopId: number,
  userId: number,
  isActive: boolean
): Promise<ActionResult<void>> {
  const me = await requireSuperAdmin();
  return runAction(async () => {
    await setShopAdminActive(shopId, userId, isActive, me.id);
    revalidatePlatform(shopId);
  });
}
