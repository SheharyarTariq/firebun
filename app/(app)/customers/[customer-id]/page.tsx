import type { Metadata } from "next";
import { notFound } from "next/navigation";
import CustomerDetails from "@/components/customers/customer-details";
import { requireShopUser } from "@/server/auth/dal";
import { getCustomerDetails } from "@/server/customers/queries";

interface PageProps {
  params: Promise<{ "customer-id": string }>;
}

function parseId(raw: string): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const id = parseId((await params)["customer-id"]);
  if (!id) return { title: "Customer" };
  const { shopId } = await requireShopUser();
  const details = await getCustomerDetails(shopId, id);
  return { title: details?.customer.name ?? "Customer" };
}

export default async function CustomerPage({ params }: PageProps) {
  const id = parseId((await params)["customer-id"]);
  if (!id) notFound();
  const user = await requireShopUser();
  const details = await getCustomerDetails(user.shopId, id);
  if (!details) notFound();

  return <CustomerDetails details={details} isAdmin={user.role === "admin"} />;
}
