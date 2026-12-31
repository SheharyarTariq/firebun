"use server";

import { revalidatePath } from "next/cache";
import {
  billSchema,
  inventoryItemSchema,
  lowStockLimitsSchema,
  productIdsSchema,
  purchaseSchema,
  stockCountSchema,
  supplierSchema,
  wastageSchema,
  type BillFormInput,
  type InventoryItemFormInput,
  type LowStockLimitsFormInput,
  type PurchaseFormInput,
  type StockCountFormInput,
  type SupplierFormInput,
  type WastageFormInput,
} from "@/components/inventory/schema";
import { requireShopAdmin } from "@/server/auth/dal";
import { addProductsToShop, type AddedProducts } from "@/server/catalog/service";
import {
  createItem,
  createSupplier,
  deleteBill,
  deleteInventoryItem,
  deleteMovement,
  deletePurchase,
  deleteSupplier,
  recordBill,
  recordPurchase,
  recordWastage,
  setLowStockLimits,
  setStockCount,
  updateItem,
  updateSupplier,
  type BillResult,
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

export async function addProductsAction(
  productIds: number[]
): Promise<ActionResult<AddedProducts>> {
  const { shopId } = await requireShopAdmin();
  return validatedAction(productIdsSchema, { productIds }, async () => {
    const result = await addProductsToShop(shopId, productIds);
    revalidateInventory();
    return result;
  });
}

export async function recordBillAction(input: BillFormInput): Promise<ActionResult<BillResult>> {
  const user = await requireShopAdmin();
  return validatedAction(billSchema, input, async () => {
    const result = await recordBill(user.shopId, input, user.id);
    revalidateInventory();
    return result;
  });
}

export async function deleteBillAction(billId: number): Promise<ActionResult<{ lines: number }>> {
  const { shopId } = await requireShopAdmin();
  return runAction(async () => {
    const result = await deleteBill(shopId, billId);
    revalidateInventory();
    return result;
  });
}

export async function saveSupplierAction(id: number | null, input: SupplierFormInput): Promise<ActionResult<void>> {
  const { shopId } = await requireShopAdmin();
  return validatedAction(supplierSchema, input, async () => {
    if (id === null) await createSupplier(shopId, input);
    else await updateSupplier(shopId, id, input);
    revalidateInventory();
  });
}

export async function deleteSupplierAction(id: number): Promise<ActionResult<void>> {
  const { shopId } = await requireShopAdmin();
  return runAction(async () => {
    await deleteSupplier(shopId, id);
    revalidateInventory();
  });
}
