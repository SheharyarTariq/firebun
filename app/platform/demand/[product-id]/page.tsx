import type { Metadata } from "next";
import { notFound } from "next/navigation";
import DemandProduct from "@/components/platform/demand-product";
import { requireSuperAdmin } from "@/server/auth/dal";
import { getProductDemand } from "@/server/platform/demand";
import { getPlatformToday } from "@/server/platform/queries";
import { FINANCE_PRESETS, resolvePeriod } from "@/utils/helper";

export const metadata: Metadata = { title: "Product" };

interface PageProps {
  params: Promise<{ "product-id": string }>;
  searchParams: Promise<{ period?: string; from?: string; to?: string }>;
}

export default async function DemandProductPage({ params, searchParams }: PageProps) {
  const [, { "product-id": rawId }, query] = await Promise.all([requireSuperAdmin(), params, searchParams]);
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647) notFound();
  const today = getPlatformToday();
  const { preset, range } = resolvePeriod(query, today, FINANCE_PRESETS, "last30");
  const demand = await getProductDemand(id, range, today);
  if (!demand) notFound();
  return <DemandProduct product={demand.product} shops={demand.shops} preset={preset} range={range} today={today} />;
}
