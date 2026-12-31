"use client";

import { useState, useTransition } from "react";
import { Plus, Trash2, Truck } from "lucide-react";
import toast from "react-hot-toast";
import { deleteSupplierAction, saveSupplierAction } from "@/app/(app)/(admin)/inventory/actions";
import Badge from "@/components/common/Badge";
import BottomSheet from "@/components/common/BottomSheet";
import Button from "@/components/common/Button";
import Card from "@/components/common/Card";
import ConfirmSheet from "@/components/common/ConfirmSheet";
import EmptyState from "@/components/common/EmptyState";
import Input from "@/components/common/Input";
import ListRow from "@/components/common/ListRow";
import Toggle from "@/components/common/Toggle";
import PageBody from "@/components/layout/page-body";
import PageHeader from "@/components/layout/page-header";
import type { SupplierRow } from "@/server/inventory/bills";
import { callAction } from "@/utils/call-action";
import { cn } from "@/utils/cn";
import { capsName, formatBusinessDate, formatMoney, formatPhone } from "@/utils/helper";
import { routes } from "@/utils/routes";
import { validateAndSetErrors } from "@/utils/validation";
import { supplierSchema, type SupplierFormInput } from "../schema";

export default function SuppliersScreen({ suppliers }: { suppliers: SupplierRow[] }) {
  const [sheet, setSheet] = useState<{ open: boolean; key: number; supplier?: SupplierRow }>({ open: false, key: 0 });
  const openSheet = (supplier?: SupplierRow) => setSheet((s) => ({ open: true, key: s.key + 1, supplier }));

  return (
    <>
      <PageHeader
        title="Suppliers"
        subtitle="Who you buy from"
        backHref={routes.ui.bills}
        actions={
          <Button size="sm" startIcon={<Plus className="h-4 w-4" />} onClick={() => openSheet()}>
            Add
          </Button>
        }
      />
      <PageBody>
        {suppliers.length === 0 ? (
          <EmptyState icon={Truck} title="No suppliers yet" description="A supplier named on a stock bill is added here by itself. Add a phone number to call or message them." />
        ) : (
          <Card className="divide-y divide-border p-0">
            {suppliers.map((s) => (
              <ListRow key={s.id} onClick={() => openSheet(s)} trailing="pencil">
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate font-medium", !s.isActive && "text-muted")}>{s.name}</span>
                  <span className="block truncate text-label text-muted">
                    {[s.phone ? formatPhone(s.phone) : "No phone", s.lastBought ? `last ${formatBusinessDate(s.lastBought, "d MMM")}` : "no bills yet"].join(" · ")}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  {s.bills > 0 && <span className="font-semibold tabular-nums">{formatMoney(s.spent)}</span>}
                  {!s.isActive && <Badge>Hidden</Badge>}
                </span>
              </ListRow>
            ))}
          </Card>
        )}
      </PageBody>
      <SupplierSheet key={sheet.key} open={sheet.open} onOpenChange={(open) => setSheet((s) => ({ ...s, open }))} supplier={sheet.supplier} />
    </>
  );
}

interface SupplierSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  supplier?: SupplierRow;
}

/** The parent remounts this with a new `key` per open so the form starts fresh. */
function SupplierSheet({ open, onOpenChange, supplier }: SupplierSheetProps) {
  const [name, setName] = useState(supplier?.name ?? "");
  const [phone, setPhone] = useState(supplier?.phone ? formatPhone(supplier.phone) : "");
  const [isActive, setIsActive] = useState(supplier?.isActive ?? true);
  const [deleting, setDeleting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isPending, startTransition] = useTransition();
  const clearError = (field: string) => errors[field] && setErrors((prev) => ({ ...prev, [field]: "" }));

  const handleSubmit = async () => {
    const values: SupplierFormInput = { name, phone, isActive };
    if (!(await validateAndSetErrors(supplierSchema, values, setErrors))) return;
    startTransition(async () => {
      const result = await callAction(saveSupplierAction(supplier?.id ?? null, values));
      if (!result.ok) {
        if (result.fieldErrors) setErrors(result.fieldErrors);
        toast.error(result.error);
        return;
      }
      toast.success(`${capsName(name)} saved`);
      onOpenChange(false);
    });
  };

  const handleDelete = () => {
    if (!supplier) return;
    startTransition(async () => {
      const result = await callAction(deleteSupplierAction(supplier.id));
      setDeleting(false);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`${supplier.name} deleted`);
      onOpenChange(false);
    });
  };

  return (
    <>
      {supplier && (
        <ConfirmSheet
          open={deleting}
          onOpenChange={setDeleting}
          title={`Delete ${supplier.name}?`}
          description="It has no bills, so nothing else changes."
          confirmLabel="Delete"
          destructive
          isLoading={isPending}
          onConfirm={handleDelete}
        />
      )}
      <BottomSheet
        open={open && !deleting}
        onOpenChange={onOpenChange}
        onSubmit={handleSubmit}
        guardUnsaved
        title={supplier ? "Edit supplier" : "New supplier"}
        footer={
          <div className="flex gap-2">
            {supplier && supplier.bills === 0 && (
              <Button variant="outline" size="lg" aria-label="Delete supplier" className="px-4 text-danger" onClick={() => setDeleting(true)}>
                <Trash2 className="h-5 w-5" />
              </Button>
            )}
            <Button size="lg" className="flex-1" isLoading={isPending} type="submit">
              Save
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Input
            label="Name"
            placeholder="e.g. Metro"
            autoComplete="off"
            caps
            data-autofocus={supplier ? undefined : "true"}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              clearError("name");
            }}
            error={errors.name}
            hint={supplier && supplier.bills > 0 ? "Saved bills keep the name they were entered with." : undefined}
          />
          <Input
            label="Phone (optional)"
            type="tel"
            inputMode="tel"
            autoComplete="off"
            placeholder="0300 1234567"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              clearError("phone");
            }}
            error={errors.phone}
            hint="For sending them your buying list on WhatsApp."
          />
          {supplier && (
            <Toggle label="In use" description="Off = not offered on new bills. Its old bills stay." checked={isActive} onChange={setIsActive} />
          )}
        </div>
      </BottomSheet>
    </>
  );
}
