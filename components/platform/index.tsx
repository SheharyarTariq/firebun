import { ChartNoAxesColumn, PackageSearch, Plus, Store } from "lucide-react";
import Badge from "@/components/common/Badge";
import Card from "@/components/common/Card";
import EmptyState from "@/components/common/EmptyState";
import LinkButton from "@/components/common/LinkButton";
import ListRow from "@/components/common/ListRow";
import SectionHeading from "@/components/common/SectionHeading";
import PageHeader from "@/components/layout/page-header";
import PageBody from "@/components/layout/page-body";
import type { ShopOverviewRow, WaitingShop } from "@/server/platform/queries";
import { cn } from "@/utils/cn";
import {
  formatBusinessDate,
  formatDateTime,
  formatMoney,
  formatSignedMoney,
  periodSearch,
  rangeDays,
  type DateRange,
  type PeriodPreset,
} from "@/utils/helper";
import { routes } from "@/utils/routes";
import PeriodNav from "./period-nav";
import WaitingShops from "./waiting-shops";

interface PlatformOverviewProps {
  shops: ShopOverviewRow[];
  waiting: WaitingShop[];
  /** Item names shops typed that are not in the common list yet. */
  unmatched: number;
  preset: PeriodPreset;
  range: DateRange;
  today: string;
  /** The super admin's own account controls (change password, sign out). */
  account: React.ReactNode;
  me: { name: string; email: string };
}

/** Every shop on the platform and what it did in the period. Read-only figures. */
export default function PlatformOverview({ shops, waiting, unmatched, preset, range, today, account, me }: PlatformOverviewProps) {
  const totals = shops.reduce(
    (t, s) => ({
      income: t.income + s.income,
      orders: t.orders + s.orders,
      spend: t.spend + s.purchases + s.expenses,
      profit: t.profit + s.profit,
    }),
    { income: 0, orders: 0, spend: 0, profit: 0 }
  );
  const active = shops.filter((s) => s.status === "active").length;
  const subtitle =
    range.from === range.to
      ? formatBusinessDate(range.from)
      : `${formatBusinessDate(range.from)} – ${formatBusinessDate(range.to)} · ${rangeDays(range)} days`;

  return (
    <>
      <PageHeader
        title="Shops"
        subtitle={subtitle}
        actions={
          <LinkButton href={routes.ui.platformNewShop} size="sm" startIcon={<Plus className="h-4 w-4" />}>
            New shop
          </LinkButton>
        }
      />
      <PageBody gap={4}>
        <WaitingShops shops={waiting} />

        <Card className="divide-y divide-border p-0">
          <ListRow href={routes.ui.platformDemand} trailing="chevron">
            <ChartNoAxesColumn className="h-5 w-5 shrink-0 text-muted" />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">What shops buy</span>
              <span className="block truncate text-label text-muted">Every product: how much, at what price, where</span>
            </span>
          </ListRow>
          <ListRow href={unmatched > 0 ? routes.ui.platformProductsAdded : routes.ui.platformProducts} trailing="chevron">
            <PackageSearch className="h-5 w-5 shrink-0 text-muted" />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">Product list</span>
              <span className="block truncate text-label text-muted">What every shop can pick from</span>
            </span>
            {unmatched > 0 && <Badge variant="warning">{unmatched} new</Badge>}
          </ListRow>
        </Card>

        <PeriodNav preset={preset} range={range} today={today} />

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile label="Income" value={formatMoney(totals.income)} hint={`${totals.orders} paid order${totals.orders === 1 ? "" : "s"}`} tone="success" />
          <Tile label="Profit (est.)" value={formatSignedMoney(totals.profit)} hint="Income − ingredients − expenses" tone={totals.profit >= 0 ? "success" : "danger"} />
          <Tile label="Spend" value={formatMoney(totals.spend)} hint="Stock bought + expenses" tone="warning" />
          <Tile label="Shops" value={`${active}`} hint={active === shops.length ? "All active" : `of ${shops.length} · ${shops.length - active} suspended`} />
        </div>

        {shops.length === 0 ? (
          <EmptyState icon={Store} title="No shops yet" description="Create the first shop and its admin; they sign in on the normal sign-in page." />
        ) : (
          <Card className="divide-y divide-border p-0">
            {shops.map((shop) => (
              <ListRow key={shop.id} href={`${routes.ui.platformShop(shop.id)}${periodSearch(preset, range)}`} trailing="chevron">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 font-medium">
                    <span className="truncate">{shop.name}</span>
                    {shop.status === "suspended" && <Badge variant="danger">Suspended</Badge>}
                  </p>
                  <p className="truncate text-xs text-muted">
                    {shop.area || shop.city ? `${[shop.area, shop.city].filter(Boolean).join(", ")} · ` : ""}
                    {shop.admins} admin{shop.admins === 1 ? "" : "s"} · {shop.staff} staff ·{" "}
                    {shop.lastOrderAt ? `last order ${formatDateTime(shop.lastOrderAt)}` : "no orders yet"}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-semibold tabular-nums">{formatMoney(shop.income)}</p>
                  <p className={cn("text-xs tabular-nums", shop.profit < 0 ? "text-danger" : "text-muted")}>
                    {shop.orders} order{shop.orders === 1 ? "" : "s"} · {formatSignedMoney(shop.profit)}
                  </p>
                </div>
              </ListRow>
            ))}
          </Card>
        )}

        <section className="space-y-2">
          <SectionHeading className="px-1">Your account</SectionHeading>
          <Card className="space-y-3">
            <div className="min-w-0">
              <p className="truncate font-semibold">{me.name}</p>
              <p className="truncate text-sm text-muted">{me.email} · Super admin</p>
            </div>
            <div className="space-y-2">{account}</div>
          </Card>
        </section>
      </PageBody>
    </>
  );
}

function Tile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "success" | "warning" | "danger" }) {
  return (
    <Card className="space-y-1 p-3">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
      <p className={cn("text-xl font-bold tabular-nums", tone === "success" && "text-success", tone === "warning" && "text-warning", tone === "danger" && "text-danger")}>
        {value}
      </p>
      {hint && <p className="text-label text-muted">{hint}</p>}
    </Card>
  );
}
