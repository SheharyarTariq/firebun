import type { Metadata } from "next";
import BillForm from "@/components/inventory/bill-form";
import { requireShopAdmin } from "@/server/auth/dal";
import { listProductsForShop } from "@/server/catalog/queries";
import { getBillChoices } from "@/server/inventory/bills";

export const metadata: Metadata = { title: "New stock bill" };

export default async function NewBillPage() {
  const { shopId } = await requireShopAdmin();
  const [choices, products] = await Promise.all([getBillChoices(shopId), listProductsForShop(shopId)]);
  return <BillForm shopId={shopId} items={choices.items} suppliers={choices.suppliers} products={products.filter((p) => !p.inShop)} />;
}
