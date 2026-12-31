import type { Metadata } from "next";
import { notFound } from "next/navigation";
import BillDetails from "@/components/inventory/bill-details";
import { requireShopAdmin } from "@/server/auth/dal";
import { getBill } from "@/server/inventory/bills";

export const metadata: Metadata = { title: "Stock bill" };

interface PageProps {
  params: Promise<{ "bill-id": string }>;
}

export default async function BillPage({ params }: PageProps) {
  const [{ shopId }, { "bill-id": raw }] = await Promise.all([requireShopAdmin(), params]);
  const id = Number(raw);
  // Beyond a Postgres integer the lookup would fail instead of finding nothing.
  if (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647) notFound();
  const bill = await getBill(shopId, id);
  if (!bill) notFound();
  return <BillDetails bill={bill} />;
}
