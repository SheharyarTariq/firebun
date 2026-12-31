"use server";

import { revalidatePath } from "next/cache";
import {
  createShopSchema,
  itemGroupSchema,
  productSchema,
  shopAdminSchema,
  type CreateShopFormInput,
  type ProductFormInput,
  type ShopAdminFormInput,
} from "@/components/platform/schema";
import { resetPasswordSchema, type ResetPasswordFormInput } from "@/components/users/schema";
import type { ShopStatus } from "@/db/schema";
import { requireSuperAdmin } from "@/server/auth/dal";
import {
  createProduct,
  deleteProduct,
  matchItems,
  setItemsSkipped,
  unmatchItems,
  updateProduct,
  type ItemGroup,
} from "@/server/catalog/service";
import {
  addShopAdmin,
  createShop,
  rejectShop,
  resetShopAdminPassword,
  setShopAdminActive,
  setShopStatus,
} from "@/server/platform/service";
import { runAction, validatedAction } from "@/server/run-action";
import { fail, type ActionResult } from "@/utils/action-result";
import { validateForm } from "@/utils/validation";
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

/** Turns down a shop that registered itself; refused once it was ever approved. */
export async function rejectShopAction(shopId: number): Promise<ActionResult<void>> {
  await requireSuperAdmin();
  return runAction(async () => {
    await rejectShop(shopId);
    revalidatePlatform();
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

// ---------------------------------------------------------------------------
// The common product list
// ---------------------------------------------------------------------------

/** The list itself, the count on the front page, and demand, which adds up by product. */
function revalidateProducts() {
  revalidatePath(routes.ui.platform, "layout");
}

/** `from` is the name a shop typed, when a product is made out of it. */
export async function createProductAction(
  input: ProductFormInput,
  from?: ItemGroup
): Promise<ActionResult<{ id: number; linked: number }>> {
  await requireSuperAdmin();
  if (from && Object.keys(await validateForm(itemGroupSchema, from)).length > 0) return fail("Unknown item. Refresh the page.");
  return validatedAction(productSchema, input, async () => {
    const result = await createProduct(input, from);
    revalidateProducts();
    return result;
  });
}

export async function updateProductAction(id: number, input: ProductFormInput): Promise<ActionResult<void>> {
  await requireSuperAdmin();
  return validatedAction(productSchema, input, async () => {
    await updateProduct(id, input);
    revalidateProducts();
  });
}

export async function deleteProductAction(id: number): Promise<ActionResult<void>> {
  await requireSuperAdmin();
  return runAction(async () => {
    await deleteProduct(id);
    revalidateProducts();
  });
}

export async function matchItemsAction(group: ItemGroup, productId: number): Promise<ActionResult<{ linked: number }>> {
  await requireSuperAdmin();
  return validatedAction(itemGroupSchema, group, async () => {
    const result = await matchItems(group, productId);
    revalidateProducts();
    return result;
  });
}

export async function unmatchItemsAction(productId: number, name: string): Promise<ActionResult<{ unlinked: number }>> {
  await requireSuperAdmin();
  return runAction(async () => {
    const result = await unmatchItems(productId, name);
    revalidateProducts();
    return result;
  });
}

export async function setItemsSkippedAction(group: ItemGroup, skipped: boolean): Promise<ActionResult<void>> {
  await requireSuperAdmin();
  return validatedAction(itemGroupSchema, group, async () => {
    await setItemsSkipped(group, skipped);
    revalidateProducts();
  });
}
