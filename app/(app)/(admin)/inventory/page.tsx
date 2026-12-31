import type { Metadata } from "next";
import InventoryScreen from "@/components/inventory";
import { requireShopAdmin } from "@/server/auth/dal";
import { listInventoryItems } from "@/server/inventory/queries";

export const metadata: Metadata = { title: "Inventory" };

export default async function InventoryPage() {
  const { shopId } = await requireShopAdmin();
  const items = await listInventoryItems(shopId);
  return <InventoryScreen items={items} />;
}
