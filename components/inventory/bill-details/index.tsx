"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { deleteBillAction } from "@/app/(app)/(admin)/inventory/actions";
import Button from "@/components/common/Button";
import Card from "@/components/common/Card";
import ConfirmSheet from "@/components/common/ConfirmSheet";
import LinkButton from "@/components/common/LinkButton";
import ListRow from "@/components/common/ListRow";
import PageBody from "@/components/layout/page-body";
import PageHeader from "@/components/layout/page-header";
import type { BillFull } from "@/server/inventory/bills";
import { callAction } from "@/utils/call-action";
import { formatBusinessDate, formatCostPerUnit, formatDateTime, formatMoney, formatPhone } from "@/utils/helper";
import { routes } from "@/utils/routes";

/** A saved bill, read-only: a mistake on one line is deleted from the item's Purchases tab. */
export default function BillDetails({ bill }: { bill: BillFull }) {
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const [isPending, startTransition] = useTransition();
  // The name as it was when the bill was saved, like an order's item names.
  const supplier = bill.lines[0]?.supplier ?? bill.supplier?.name ?? null;
  const total = bill.lines.reduce((n, l) => n + (l.voidedAt ? 0 : l.totalCost), 0);
  const count = `${bill.lines.length} item${bill.lines.length === 1 ? "" : "s"}`;

  const handleDelete = () => {
    startTransition(async () => {
      const result = await callAction(deleteBillAction(bill.id));
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Bill deleted");
      router.push(routes.ui.bills);
    });
  };

  return (
    <>
      <PageHeader title={supplier ?? "Stock bill"} subtitle={`${formatBusinessDate(bill.billDate)} · ${count}`} backHref={routes.ui.bills} />
      <PageBody gap={4}>
        <Card className="space-y-1">
          <p className="text-label text-muted">Bill total</p>
          <p className="text-3xl font-bold tabular-nums">{formatMoney(total)}</p>
          {bill.note && <p className="text-sm">{bill.note}</p>}
          <p className="text-label text-muted">
            Entered by {bill.createdByUser.name} · {formatDateTime(bill.createdAt)}
          </p>
          {bill.supplier?.phone && (
            <a href={`tel:${bill.supplier.phone}`} className="inline-flex min-h-11 items-center font-medium underline">
              Call {formatPhone(bill.supplier.phone)}
            </a>
          )}
        </Card>

        <Card className="divide-y divide-border p-0">
          {bill.lines.map((line) => (
            <ListRow key={line.id} href={routes.ui.inventoryItemDetails(line.item.id)} trailing="chevron">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{line.item.name}</span>
                <span className="block truncate text-label text-muted tabular-nums">
                  {line.enteredQty} {line.enteredUnit === "pack" ? (line.item.packLabel ?? "pack") : line.enteredUnit} ·{" "}
                  {formatCostPerUnit(line.unitCost, line.item.displayUnit)}
                </span>
              </span>
              <span className="shrink-0 font-semibold tabular-nums">{formatMoney(line.totalCost)}</span>
            </ListRow>
          ))}
        </Card>

        <div className="flex gap-2 lg:max-w-md">
          <Button variant="outline" size="lg" className="px-4 text-danger" aria-label="Delete bill" onClick={() => setDeleting(true)}>
            <Trash2 className="h-5 w-5" />
          </Button>
          <LinkButton href={routes.ui.newBill} size="lg" className="flex-1" startIcon={<Plus className="h-5 w-5" />}>
            New bill
          </LinkButton>
        </div>
      </PageBody>

      <ConfirmSheet
        open={deleting}
        onOpenChange={setDeleting}
        title="Delete this bill?"
        description={`${count} for ${formatMoney(total)} disappear from the ledger and from spend reports for ${formatBusinessDate(bill.billDate)}. Stock and average costs are recalculated as if the bill was never entered.`}
        confirmLabel="Delete"
        destructive
        isLoading={isPending}
        onConfirm={handleDelete}
      />
    </>
  );
}
