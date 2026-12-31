"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ChartNoAxesColumn } from "lucide-react";
import Card from "@/components/common/Card";
import Chips from "@/components/common/Chips";
import EmptyState from "@/components/common/EmptyState";
import ListRow from "@/components/common/ListRow";
import SectionHeading from "@/components/common/SectionHeading";
import Select from "@/components/common/Select";
import PageBody from "@/components/layout/page-body";
import PageHeader from "@/components/layout/page-header";
import HeroStat from "@/components/layout/page-header/hero-stat";
import type { ProductCategory } from "@/db/schema/catalog";
import type { Demand, DemandRow } from "@/server/platform/demand";
import { type DateRange, formatMoney, formatPricePer, formatQty, type PeriodPreset, periodSearch } from "@/utils/helper";
import { PRODUCT_CATEGORY_OPTIONS } from "@/utils/products";
import { routes } from "@/utils/routes";
import PeriodNav from "../period-nav";

interface DemandScreenProps {
  demand: Demand;
  cities: string[];
  city: string | null;
  preset: PeriodPreset;
  range: DateRange;
  today: string;
}

/** What all shops buy, per product, biggest spend first. */
export default function DemandScreen({ demand, cities, city, preset, range, today }: DemandScreenProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [shelf, setShelf] = useState<ProductCategory | "all">("all");

  const listed = useMemo(() => demand.rows.filter((r) => r.productId !== null), [demand]);
  const others = demand.rows.filter((r) => r.productId === null);
  const visible = listed.filter((r) => shelf === "all" || r.category === shelf);
  const sum = (rows: DemandRow[]) => rows.reduce((n, r) => n + r.spend, 0);

  return (
    <>
      <PageHeader
        title="What shops buy"
        backHref={routes.ui.platform}
        hero={
          <HeroStat
            figures={[
              { label: "Stock bought", value: formatMoney(demand.spend) },
              { label: "Shops buying", value: String(demand.shops) },
            ]}
          />
        }
      />
      <PageBody>
        <PeriodNav preset={preset} range={range} today={today} extra={city ? { city } : undefined} />
        {cities.length > 0 && (
          <Select
            aria-label="City"
            containerClassName="lg:max-w-md"
            value={city ?? ""}
            options={[{ value: "", label: "All cities" }, ...cities.map((c) => ({ value: c, label: c }))]}
            onChange={(e) => router.push(`${pathname}${periodSearch(preset, range, e.target.value ? { city: e.target.value } : undefined)}`)}
          />
        )}

        {demand.rows.length === 0 ? (
          <EmptyState icon={ChartNoAxesColumn} title="Nothing bought" description="No shop recorded a purchase in this period." />
        ) : (
          <>
            {listed.length > 0 && (
              <>
                <Chips<ProductCategory | "all">
                  aria-label="Shelf"
                  value={shelf}
                  onChange={setShelf}
                  options={[{ value: "all", label: "All" }, ...PRODUCT_CATEGORY_OPTIONS.filter((c) => c.value === shelf || listed.some((r) => r.category === c.value))]}
                />
                <section className="space-y-2">
                  <Heading title="Products" total={sum(visible)} />
                  {visible.length === 0 ? (
                    <p className="px-1 text-sm text-muted">Nothing on this shelf in this period.</p>
                  ) : (
                    <Rows rows={visible} hrefFor={(r) => `${routes.ui.platformDemandProduct(r.productId as number)}${periodSearch(preset, range)}`} />
                  )}
                </section>
              </>
            )}
            {others.length > 0 && shelf === "all" && (
              <section className="space-y-2">
                <Heading title="Not in the product list yet" total={sum(others)} />
                <p className="px-1 text-label text-muted">Names shops typed. Match them in the product list so the same thing adds up as one.</p>
                <Rows rows={others} hrefFor={() => routes.ui.platformProductsAdded} />
              </section>
            )}
          </>
        )}
      </PageBody>
    </>
  );
}

function Heading({ title, total }: { title: string; total: number }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-1">
      <SectionHeading>{title}</SectionHeading>
      <span className="text-sm font-medium tabular-nums">{formatMoney(total)}</span>
    </div>
  );
}

function Rows({ rows, hrefFor }: { rows: DemandRow[]; hrefFor: (row: DemandRow) => string }) {
  return (
    <Card className="divide-y divide-border p-0">
      {rows.map((r) => (
        <ListRow key={r.productId ?? `${r.baseUnit}|${r.name}`} dense href={hrefFor(r)} trailing="chevron">
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{r.name}</span>
            <span className="block truncate text-label text-muted">
              {formatQty(r.quantity, r.baseUnit)} · {formatPricePer(r.averageUnitCost, r.baseUnit)}
            </span>
            {r.places.length > 0 && <span className="block truncate text-label text-muted">{r.places.join(" · ")}</span>}
          </span>
          <span className="shrink-0 text-right">
            <span className="block font-semibold tabular-nums">{formatMoney(r.spend)}</span>
            <span className="block text-label text-muted">
              {r.shops} shop{r.shops === 1 ? "" : "s"}
            </span>
          </span>
        </ListRow>
      ))}
    </Card>
  );
}
