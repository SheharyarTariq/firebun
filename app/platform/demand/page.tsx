import type { Metadata } from "next";
import DemandScreen from "@/components/platform/demand";
import { requireSuperAdmin } from "@/server/auth/dal";
import { getDemand, listCities } from "@/server/platform/demand";
import { getPlatformToday } from "@/server/platform/queries";
import { FINANCE_PRESETS, resolvePeriod } from "@/utils/helper";

export const metadata: Metadata = { title: "What shops buy" };

interface PageProps {
  searchParams: Promise<{ period?: string; from?: string; to?: string; city?: string | string[] }>;
}

export default async function DemandPage({ searchParams }: PageProps) {
  const [, query] = await Promise.all([requireSuperAdmin(), searchParams]);
  const today = getPlatformToday();
  const { preset, range } = resolvePeriod(query, today, FINANCE_PRESETS, "last30");
  const cities = await listCities();
  const city = cities.find((c) => c === query.city) ?? null;
  const demand = await getDemand(range, city ?? undefined);
  return <DemandScreen demand={demand} cities={cities} city={city} preset={preset} range={range} today={today} />;
}
