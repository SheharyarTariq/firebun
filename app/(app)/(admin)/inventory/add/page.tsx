import type { Metadata } from "next";
import AddProducts from "@/components/inventory/add-products";
import { requireShopAdmin } from "@/server/auth/dal";
import { listProductsForShop } from "@/server/catalog/queries";

export const metadata: Metadata = { title: "Add items" };

export default async function AddProductsPage() {
  const { shopId } = await requireShopAdmin();
  return <AddProducts products={await listProductsForShop(shopId)} />;
}
