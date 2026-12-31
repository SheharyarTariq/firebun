import Link from "next/link";
import { ChevronLeft, ChevronRight, Plus, ReceiptText, Truck } from "lucide-react";
import Card from "@/components/common/Card";
import EmptyState from "@/components/common/EmptyState";
import LinkButton from "@/components/common/LinkButton";
import ListRow from "@/components/common/ListRow";
import SectionHeading from "@/components/common/SectionHeading";
import PageBody from "@/components/layout/page-body";
import PageHeader from "@/components/layout/page-header";
import type { BillRow } from "@/server/inventory/bills";
import { formatBusinessDate, formatMoney } from "@/utils/helper";
import { routes } from "@/utils/routes";

interface BillsScreenProps {
  bills: BillRow[];
  total: number;
  page: number;
  pageSize: number;
}

/** Saved stock bills, newest first, grouped by month. */
export default function BillsScreen({ bills, total, page, pageSize }: BillsScreenProps) {
  const months = new Map<string, BillRow[]>();
  for (const bill of bills) {
    const month = formatBusinessDate(bill.billDate, "MMMM yyyy");
    months.set(month, [...(months.get(month) ?? []), bill]);
  }
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const pageHref = (p: number) => (p > 1 ? `${routes.ui.bills}?page=${p}` : routes.ui.bills);

  return (
    <>
      <PageHeader
        title="Stock bills"
        subtitle={total > 0 ? `${total} bill${total === 1 ? "" : "s"}` : undefined}
        backHref={routes.ui.inventory}
        actions={
          <LinkButton href={routes.ui.newBill} size="sm" startIcon={<Plus className="h-4 w-4" />}>
            New bill
          </LinkButton>
        }
      />
      <PageBody gap={4}>
        <Card className="p-0">
          <ListRow href={routes.ui.suppliers} trailing="chevron">
            <Truck className="h-5 w-5 shrink-0 text-muted" />
            <span className="min-w-0 flex-1 font-medium">Suppliers</span>
          </ListRow>
        </Card>

        {bills.length === 0 ? (
          <EmptyState
            icon={ReceiptText}
            title={page > 1 ? "Nothing on this page" : "No bills yet"}
            description="Type a supplier's bill once, with every item on it, and your stock and costs follow."
          />
        ) : (
          [...months.entries()].map(([month, rows]) => (
            <section key={month} className="space-y-2">
              <SectionHeading className="px-1">{month}</SectionHeading>
              <Card className="divide-y divide-border p-0">
                {rows.map((bill) => (
                  <ListRow key={bill.id} href={routes.ui.billDetails(bill.id)} trailing="chevron">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{bill.supplier ?? "No supplier"}</span>
                      <span className="block truncate text-label text-muted">
                        {formatBusinessDate(bill.billDate, "d MMM")} · {bill.items.slice(0, 3).join(", ")}
                        {bill.items.length > 3 ? ` +${bill.items.length - 3}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">{formatMoney(bill.total)}</span>
                  </ListRow>
                ))}
              </Card>
            </section>
          ))
        )}

        {pages > 1 && (
          <nav aria-label="Pages" className="flex items-center justify-between gap-3">
            {page > 1 ? (
              <LinkButton href={pageHref(page - 1)} variant="outline" startIcon={<ChevronLeft className="h-4 w-4" />}>
                Newer
              </LinkButton>
            ) : (
              <span />
            )}
            <span className="text-label text-muted tabular-nums">
              Page {page} of {pages}
            </span>
            {page < pages ? (
              <LinkButton href={pageHref(page + 1)} variant="outline">
                Older <ChevronRight className="h-4 w-4" />
              </LinkButton>
            ) : (
              <span />
            )}
          </nav>
        )}

        <p className="px-1 text-label text-muted">
          Every purchase, with or without a bill, is in{" "}
          <Link href={routes.ui.financePurchases} className="underline">
            Finance → Purchases
          </Link>
          .
        </p>
      </PageBody>
    </>
  );
}
