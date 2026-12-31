import type { Metadata } from "next";
import BillsScreen from "@/components/inventory/bills";
import { requireShopAdmin } from "@/server/auth/dal";
import { BILLS_PAGE_SIZE, listBills } from "@/server/inventory/bills";

export const metadata: Metadata = { title: "Stock bills" };

interface PageProps {
  searchParams: Promise<{ page?: string }>;
}

export default async function BillsPage({ searchParams }: PageProps) {
  const [{ shopId }, query] = await Promise.all([requireShopAdmin(), searchParams]);
  const asked = Number(query.page);
  const page = Number.isInteger(asked) && asked > 0 && asked < 100_000 ? asked : 1;
  const { bills, total } = await listBills(shopId, page);
  return <BillsScreen bills={bills} total={total} page={page} pageSize={BILLS_PAGE_SIZE} />;
}
