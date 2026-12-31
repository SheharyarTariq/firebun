import type { Metadata } from "next";
import SuppliersScreen from "@/components/inventory/suppliers";
import { requireShopAdmin } from "@/server/auth/dal";
import { listSuppliers } from "@/server/inventory/bills";

export const metadata: Metadata = { title: "Suppliers" };

export default async function SuppliersPage() {
  const { shopId } = await requireShopAdmin();
  return <SuppliersScreen suppliers={await listSuppliers(shopId)} />;
}
