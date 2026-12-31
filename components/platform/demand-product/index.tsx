import { MessageCircle, Phone, Store } from "lucide-react";
import Badge from "@/components/common/Badge";
import Card from "@/components/common/Card";
import EmptyState from "@/components/common/EmptyState";
import PageBody from "@/components/layout/page-body";
import PageHeader from "@/components/layout/page-header";
import HeroStat from "@/components/layout/page-header/hero-stat";
import type { CatalogProduct } from "@/db/schema";
import type { ProductShop } from "@/server/platform/demand";
import { daysBetween } from "@/utils/buying";
import { type DateRange, formatBusinessDate, formatMoney, formatPhone, formatPricePer, formatQty, type PeriodPreset, periodSearch } from "@/utils/helper";
import { routes } from "@/utils/routes";
import { whatsappLink } from "@/utils/whatsapp";
import PeriodNav from "../period-nav";

interface DemandProductProps {
  product: CatalogProduct;
  shops: ProductShop[];
  preset: PeriodPreset;
  range: DateRange;
  today: string;
}

/** One product: which shops stock it, what they pay, and when each will likely buy again. */
export default function DemandProduct({ product, shops, preset, range, today }: DemandProductProps) {
  const quantity = shops.reduce((n, s) => n + s.quantity, 0);
  const spend = shops.reduce((n, s) => n + s.spend, 0);
  return (
    <>
      <PageHeader
        title={product.name}
        subtitle={`${shops.length} shop${shops.length === 1 ? "" : "s"} stock it`}
        backHref={`${routes.ui.platformDemand}${periodSearch(preset, range)}`}
        hero={
          <HeroStat
            figures={[
              { label: "Bought", value: formatQty(quantity, product.baseUnit) },
              { label: "Spent", value: formatMoney(spend) },
            ]}
          />
        }
      />
      <PageBody>
        <PeriodNav preset={preset} range={range} today={today} />
        {quantity > 0 && <p className="px-1 text-sm text-muted">Average price {formatPricePer(spend / quantity, product.baseUnit)} in this period.</p>}
        {shops.length === 0 ? (
          <EmptyState icon={Store} title="No shop stocks it yet" description="It is in the product list, but nobody has added it." />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {shops.map((s) => (
              <ShopCard key={s.shopId} shop={s} product={product} today={today} />
            ))}
          </div>
        )}
      </PageBody>
    </>
  );
}

function ShopCard({ shop, product, today }: { shop: ProductShop; product: CatalogProduct; today: string }) {
  const names = shop.itemNames.filter((n) => n !== product.name);
  const lines: [string, string][] = [
    ["In this period", shop.quantity > 0 ? `${formatQty(shop.quantity, product.baseUnit)} for ${formatMoney(shop.spend)}` : "None"],
    [
      "Last bought",
      shop.lastBought ? `${formatBusinessDate(shop.lastBought)}${shop.lastUnitCost ? ` at ${formatPricePer(shop.lastUnitCost, product.baseUnit)}` : ""}` : "Never",
    ],
    [
      "Usually",
      shop.everyDays && shop.usualQty ? `${formatQty(shop.usualQty, product.baseUnit)} every ${shop.everyDays === 1 ? "day" : `${shop.everyDays} days`}` : "Not enough buying to tell",
    ],
  ];
  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold">{shop.shopName}</p>
          <p className="truncate text-label text-muted">
            {[[shop.area, shop.city].filter(Boolean).join(", ") || "No area saved", names.length > 0 ? `calls it ${names.join(", ")}` : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        {shop.status === "suspended" ? <Badge variant="danger">Suspended</Badge> : shop.nextDate && <NextBuy date={shop.nextDate} today={today} />}
      </div>
      <dl className="space-y-1 text-sm">
        {lines.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3">
            <dt className="shrink-0 text-muted">{label}</dt>
            <dd className="text-right font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {shop.phone ? (
        <p className="flex flex-wrap gap-x-5 text-sm font-medium">
          <a href={`tel:${shop.phone}`} className="inline-flex min-h-11 items-center gap-1.5 underline">
            <Phone className="h-4 w-4" /> {formatPhone(shop.phone)}
          </a>
          <a href={whatsappLink("", shop.phone)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 underline">
            <MessageCircle className="h-4 w-4" /> WhatsApp
          </a>
        </p>
      ) : (
        <p className="text-label text-muted">No phone saved.</p>
      )}
    </Card>
  );
}

function NextBuy({ date, today }: { date: string; today: string }) {
  const days = daysBetween(today, date);
  if (days <= 0) return <Badge variant="warning">{days === 0 ? "Due today" : "Due now"}</Badge>;
  return <Badge variant={days <= 2 ? "warning" : "neutral"}>{days === 1 ? "Due tomorrow" : `Due ${formatBusinessDate(date, "d MMM")}`}</Badge>;
}
