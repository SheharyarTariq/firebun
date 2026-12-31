import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Banner from "@/components/common/Banner";
import FinanceReportView from "@/components/finance/report";
import PageHeader from "@/components/layout/page-header";
import PageBody from "@/components/layout/page-body";
import IngredientPurchases from "@/components/platform/ingredient-purchases";
import PeriodNav from "@/components/platform/period-nav";
import ShopAccess from "@/components/platform/shop-access";
import { requireSuperAdmin } from "@/server/auth/dal";
import { getFinanceReport } from "@/server/finance/queries";
import { getPlatformShop, getPurchasesByIngredient } from "@/server/platform/queries";
import { getTodayBusinessDate } from "@/server/settings/queries";
import { FINANCE_PRESETS, formatBusinessDate, formatDateTime, periodSearch, rangeDays, resolvePeriod } from "@/utils/helper";
import { routes } from "@/utils/routes";

interface PageProps {
  params: Promise<{ "shop-id": string }>;
  searchParams: Promise<{ period?: string; from?: string; to?: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  await requireSuperAdmin();
  const shop = await getPlatformShop(Number((await params)["shop-id"]));
  return { title: shop?.name ?? "Shop" };
}

/**
 * One shop, read-only: the same report its admin sees on Finance, what it buys, and who can
 * get in. `getPlatformShop` brands the id only after finding the shop, so the shop's own
 * queries run against exactly that shop and nothing here can write to it.
 */
export default async function PlatformShopPage({ params, searchParams }: PageProps) {
  const [, { "shop-id": rawId }, query] = await Promise.all([requireSuperAdmin(), params, searchParams]);
  const shop = await getPlatformShop(Number(rawId));
  if (!shop) notFound();

  const today = await getTodayBusinessDate(shop.shopId);
  const { preset, range } = resolvePeriod(query, today, FINANCE_PRESETS, "thisMonth");
  const [report, purchases] = await Promise.all([
    getFinanceReport(shop.shopId, range),
    getPurchasesByIngredient(shop.shopId, range),
  ]);
  const period =
    range.from === range.to
      ? formatBusinessDate(range.from)
      : `${formatBusinessDate(range.from)} – ${formatBusinessDate(range.to)} · ${rangeDays(range)} days`;

  return (
    <>
      <PageHeader title={shop.name} subtitle={period} backHref={`${routes.ui.platform}${periodSearch(preset, range)}`} />
      <PageBody gap={4}>
        {shop.status === "suspended" && (
          <Banner tone="danger" compact>
            Suspended — nobody from this shop can sign in.
          </Banner>
        )}
        {shop.status === "pending" && (
          <Banner tone="warning" compact>
            Waiting for approval — nobody from this shop can sign in yet.
          </Banner>
        )}
        <p className="px-1 text-xs text-muted">
          On the platform since {formatDateTime(shop.createdAt)}
          {shop.phone ? ` · ${shop.phone}` : ""}
          {shop.city || shop.area ? ` · ${[shop.area, shop.city].filter(Boolean).join(", ")}` : ""}
          {shop.address ? ` · ${shop.address}` : ""}
        </p>
        <PeriodNav preset={preset} range={range} today={today} />
        <FinanceReportView report={report} preset={preset} tabLinks={false} />
        <IngredientPurchases rows={purchases} />
        <ShopAccess
          shopId={shop.shopId}
          shopName={shop.name}
          status={shop.status}
          admins={shop.admins.map(({ id, name, email, isActive }) => ({ id, name, email, isActive }))}
          staffCount={shop.staffCount}
        />
      </PageBody>
    </>
  );
}
