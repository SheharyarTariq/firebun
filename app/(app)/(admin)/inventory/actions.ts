"use server";

import { revalidatePath } from "next/cache";
import {
  inventoryItemSchema,
  lowStockLimitsSchema,
  purchaseSchema,
  stockCountSchema,
  wastageSchema,
  type InventoryItemFormInput,
  type LowStockLimitsFormInput,
  type PurchaseFormInput,
  type StockCountFormInput,
  type WastageFormInput,
} from "@/components/inventory/schema";
import { requireShopAdmin } from "@/server/auth/dal";
import {
  createItem,
  deleteInventoryItem,
  deleteMovement,
  deletePurchase,
  recordPurchase,
  recordWastage,
  setLowStockLimits,
  setStockCount,
  updateItem,
} from "@/server/inventory/service";
import { runAction, validatedAction } from "@/server/run-action";
import type { ActionResult } from "@/utils/action-result";

/** Stock changes affect the list, the details page and the nav badge, so refresh everything. */
function revalidateInventory() {
  revalidatePath("/", "layout");
}

export async function createInventoryItemAction(
  input: InventoryItemFormInput
): Promise<ActionResult<{ id: number }>> {
  const { shopId } = await requireShopAdmin();
  return validatedAction(inventoryItemSchema, input, async () => {
    const item = await createItem(shopId, input);
    revalidateInventory();
    return { id: item.id };
  });
}

export async function updateInventoryItemAction(
  id: number,
  input: InventoryItemFormInput
): Promise<ActionResult<void>> {
  const { shopId } = await requireShopAdmin();
  return validatedAction(inventoryItemSchema, input, async () => {
    await updateItem(shopId, id, input);
    revalidateInventory();
  });
}

export async function recordPurchaseAction(
  input: PurchaseFormInput
): Promise<ActionResult<{ purchaseId: number; currentQty: number }>> {
  const user = await requireShopAdmin();
  return validatedAction(purchaseSchema, input, async () => {
    const result = await recordPurchase(user.shopId, input, user.id);
    revalidateInventory();
    return { purchaseId: result.purchaseId, currentQty: result.item.currentQty };
  });
}

export async function deletePurchaseAction(purchaseId: number): Promise<ActionResult<{ currentQty: number }>> {
  const { shopId } = await requireShopAdmin();
  return runAction(async () => {
    const item = await deletePurchase(shopId, purchaseId);
    revalidateInventory();
    return { currentQty: item.currentQty };
  });
}

export async function deleteMovementAction(movementId: number): Promise<ActionResult<{ currentQty: number }>> {
  const { shopId } = await requireShopAdmin();
  return runAction(async () => {
    const item = await deleteMovement(shopId, movementId);
    revalidateInventory();
    return { currentQty: item.currentQty };
  });
}

export async function deleteInventoryItemAction(id: number): Promise<ActionResult<void>> {
  const { shopId } = await requireShopAdmin();
  return runAction(async () => {
    await deleteInventoryItem(shopId, id);
    revalidateInventory();
  });
}

export async function setStockCountAction(
  itemId: number,
  input: StockCountFormInput
): Promise<ActionResult<{ currentQty: number; delta: number }>> {
  const user = await requireShopAdmin();
  return validatedAction(stockCountSchema, input, async () => {
    const result = await setStockCount(user.shopId, itemId, input, user.id);
    revalidateInventory();
    return { currentQty: result.item.currentQty, delta: result.delta };
  });
}

export async function recordWastageAction(
  itemId: number,
  input: WastageFormInput
): Promise<ActionResult<{ currentQty: number }>> {
  const user = await requireShopAdmin();
  return validatedAction(wastageSchema, input, async () => {
    const item = await recordWastage(user.shopId, itemId, input, user.id);
    revalidateInventory();
    return { currentQty: item.currentQty };
  });
}

export async function setLowStockLimitsAction(input: LowStockLimitsFormInput): Promise<ActionResult<void>> {
  const { shopId } = await requireShopAdmin();
  return validatedAction(lowStockLimitsSchema, input, async () => {
    await setLowStockLimits(shopId, input.limits);
    revalidateInventory();
  });
}
