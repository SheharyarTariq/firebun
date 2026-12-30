import Card from "@/components/common/Card";
import SectionHeading from "@/components/common/SectionHeading";
import type { IngredientPurchase } from "@/server/platform/queries";
import { formatMoney, formatMoneyExact, formatQty } from "@/utils/helper";

/** "Rs 450 / kg" — the average paid, in the unit people buy in. */
function perUnit(costPerBase: number, baseUnit: IngredientPurchase["baseUnit"]): string {
  if (baseUnit === "g") return `${formatMoney(costPerBase * 1000)} / kg`;
  if (baseUnit === "ml") return `${formatMoney(costPerBase * 1000)} / L`;
  return `${formatMoneyExact(costPerBase)} / pc`;
}

/** What a shop bought in the period, one row per ingredient, biggest spend first. */
export default function IngredientPurchases({ rows }: { rows: IngredientPurchase[] }) {
  const total = rows.reduce((n, r) => n + r.total, 0);
  return (
    <Card className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <SectionHeading>What it buys</SectionHeading>
        {rows.length > 0 && <span className="text-sm font-medium tabular-nums">{formatMoney(total)}</span>}
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">No stock bought in this period.</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li key={r.itemId} className="flex items-center gap-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{r.name}</span>
                <span className="block truncate text-xs text-muted">
                  {formatQty(r.quantity, r.baseUnit)} · {r.purchases} purchase{r.purchases === 1 ? "" : "s"} · avg {perUnit(r.averageUnitCost, r.baseUnit)}
                  {r.suppliers.length > 0 ? ` · ${r.suppliers.join(", ")}` : ""}
                </span>
              </span>
              <span className="shrink-0 font-medium tabular-nums">{formatMoney(r.total)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
