import type { Metadata } from "next";
import FinanceReportView from "@/components/finance/report";
import { requireShopAdmin } from "@/server/auth/dal";
import { getFinanceReport } from "@/server/finance/queries";
import { getTodayBusinessDate } from "@/server/settings/queries";
import { FINANCE_PRESETS, resolvePeriod } from "@/utils/helper";

export const metadata: Metadata = { title: "Finance" };

interface PageProps {
  searchParams: Promise<{ period?: string; from?: string; to?: string }>;
}

export default async function FinancePage({ searchParams }: PageProps) {
  const { shopId } = await requireShopAdmin();
  const [query, today] = await Promise.all([searchParams, getTodayBusinessDate(shopId)]);
  const { preset, range } = resolvePeriod(query, today, FINANCE_PRESETS, "today");
  const report = await getFinanceReport(shopId, range);
  return <FinanceReportView report={report} preset={preset} />;
}
