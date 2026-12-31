"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, ReceiptText } from "lucide-react";
import toast from "react-hot-toast";
import { recordBillAction } from "@/app/(app)/(admin)/inventory/actions";
import Banner from "@/components/common/Banner";
import Button from "@/components/common/Button";
import Card from "@/components/common/Card";
import Chips from "@/components/common/Chips";
import ConfirmSheet from "@/components/common/ConfirmSheet";
import EmptyState from "@/components/common/EmptyState";
import Input from "@/components/common/Input";
import { ListSkeleton } from "@/components/common/Skeleton";
import FloatingBar from "@/components/layout/floating-bar";
import PageBody from "@/components/layout/page-body";
import PageHeader from "@/components/layout/page-header";
import { useHydrated } from "@/components/pos/cart-store";
import type { ShopProduct } from "@/server/catalog/queries";
import type { BillItem, SupplierChoice } from "@/server/inventory/bills";
import { callAction } from "@/utils/call-action";
import { capsName, formatMoney, roundMoney, toIsoDate } from "@/utils/helper";
import { routes } from "@/utils/routes";
import { validateAndSetErrors } from "@/utils/validation";
import ItemFormSheet from "../item-form-sheet";
import { billSchema, type BillFormInput } from "../schema";
import BillLine from "./bill-line";
import { useBillDraft } from "./draft-store";
import ItemPicker from "./item-picker";
import { lineTotal, lineUnit, typedNumber } from "./line";

interface BillFormProps {
  shopId: number;
  items: BillItem[];
  suppliers: SupplierChoice[];
  products: ShopProduct[];
}

const NEW_SUPPLIER = "__new__";
/** Chips are for the regulars; the rest are one name away in the text field. */
const SUPPLIER_CHIPS = 8;

/**
 * A whole paper bill on one screen: who from, when, and every item with its price. What is
 * typed is kept on this phone until the bill is saved (`draft-store.ts`).
 */
export default function BillForm({ shopId, items, suppliers, products }: BillFormProps) {
  const router = useRouter();
  const hydrated = useHydrated();
  const draft = useBillDraft();
  const [picking, setPicking] = useState(false);
  const [creating, setCreating] = useState({ open: false, key: 0, name: "" });
  const [typingSupplier, setTypingSupplier] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isPending, startTransition] = useTransition();

  // A bill started by another shop's account in this browser is dropped, not offered here.
  useEffect(() => useBillDraft.getState().bindShop(shopId), [shopId]);

  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  // An item archived or deleted since the draft was started has nothing to be saved against.
  const lines = draft.lines.filter((l) => itemById.has(l.itemId));
  const missing = draft.lines.length - lines.length;
  const total = roundMoney(lines.reduce((n, l) => n + (lineTotal(l) ?? 0), 0));
  const paper = typedNumber(draft.paperTotal);
  const difference = paper === null ? 0 : roundMoney(paper - total);
  const date = draft.billDate ?? toIsoDate();

  const chipNames = suppliers.slice(0, SUPPLIER_CHIPS).map((s) => s.name);
  const supplierIsChip = chipNames.includes(draft.supplier);
  const showSupplierField = suppliers.length === 0 || typingSupplier || (draft.supplier !== "" && !supplierIsChip);

  const clearErrors = (prefix: string) =>
    setErrors((prev) => (Object.keys(prev).some((k) => k.startsWith(prefix)) ? Object.fromEntries(Object.entries(prev).filter(([k]) => !k.startsWith(prefix))) : prev));

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isPending) return;
    const values: BillFormInput = {
      clientId: draft.clientId,
      supplier: draft.supplier,
      billDate: date,
      note: draft.note,
      lines: lines.map((l) => ({
        itemId: l.itemId,
        enteredQty: typedNumber(l.qty) ?? NaN,
        enteredUnit: lineUnit(l, itemById.get(l.itemId) as BillItem),
        totalCost: lineTotal(l) ?? NaN,
      })),
    };
    if (!(await validateAndSetErrors(billSchema, values, setErrors))) return;
    startTransition(async () => {
      const result = await callAction(recordBillAction(values), {
        offline: "No connection. The bill is kept on this phone — save it when you are back online.",
        unreachable: "Could not reach the server. The bill is kept on this phone — tap Save again.",
      });
      if (!result.ok) {
        if (result.fieldErrors) setErrors(result.fieldErrors);
        toast.error(result.error);
        return;
      }
      toast.success(
        result.data.duplicate ? "This bill was already saved" : `Bill saved — ${result.data.lines} item${result.data.lines === 1 ? "" : "s"}, ${formatMoney(result.data.total)}`
      );
      draft.clear();
      router.push(routes.ui.billDetails(result.data.billId));
    });
  };

  const header = (
    <PageHeader
      title="New stock bill"
      subtitle={hydrated && lines.length > 0 ? `${lines.length} item${lines.length === 1 ? "" : "s"} · ${formatMoney(total)}` : undefined}
      backHref={routes.ui.bills}
      actions={
        hydrated && (draft.lines.length > 0 || draft.supplier !== "") ? (
          <Button size="sm" variant="header" onClick={() => setDiscarding(true)}>
            Discard
          </Button>
        ) : undefined
      }
    />
  );
  // The draft lives in the browser, so the server cannot draw it.
  if (!hydrated) {
    return (
      <>
        {header}
        <PageBody>
          <ListSkeleton rows={4} />
        </PageBody>
      </>
    );
  }

  return (
    <>
      {header}
      <form noValidate className="contents" onSubmit={handleSubmit}>
        <PageBody gap={4} className="pb-28">
          <Card className="space-y-4">
            <div className="space-y-2">
              {suppliers.length > 0 && (
                <Chips
                  label="Bought from"
                  wrap
                  value={showSupplierField ? NEW_SUPPLIER : draft.supplier}
                  onChange={(value) => {
                    clearErrors("supplier");
                    setTypingSupplier(value === NEW_SUPPLIER);
                    draft.set({ supplier: value === NEW_SUPPLIER ? "" : value });
                  }}
                  options={[
                    { value: "", label: "Not said" },
                    ...chipNames.map((name) => ({ value: name, label: name })),
                    { value: NEW_SUPPLIER, label: "Other…" },
                  ]}
                />
              )}
              {showSupplierField && (
                <Input
                  label={suppliers.length === 0 ? "Bought from (optional)" : undefined}
                  aria-label={suppliers.length === 0 ? undefined : "Supplier name"}
                  placeholder="e.g. Metro"
                  autoComplete="off"
                  caps
                  containerClassName="lg:max-w-md"
                  value={draft.supplier}
                  onChange={(e) => {
                    clearErrors("supplier");
                    // Kept as typed: tidying it on every key would eat the space between two words.
                    draft.set({ supplier: e.target.value.toUpperCase() });
                    setTypingSupplier(true);
                  }}
                  error={errors.supplier}
                />
              )}
            </div>
            <div className="grid grid-cols-2 items-start gap-3 lg:max-w-md">
              <Input
                label="Bill date"
                type="date"
                max={toIsoDate()}
                value={date}
                onChange={(e) => {
                  clearErrors("billDate");
                  draft.set({ billDate: e.target.value === toIsoDate() ? null : e.target.value });
                }}
                error={errors.billDate ?? errors.purchaseDate}
              />
              <Input
                label="Total on the paper"
                inputMode="decimal"
                placeholder="To check"
                value={draft.paperTotal}
                onChange={(e) => draft.set({ paperTotal: e.target.value })}
              />
            </div>
            <Input
              label="Note (optional)"
              placeholder="e.g. Paid by Ali"
              autoComplete="off"
              containerClassName="lg:max-w-md"
              value={draft.note}
              onChange={(e) => {
                clearErrors("note");
                draft.set({ note: e.target.value });
              }}
              error={errors.note}
            />
          </Card>

          {missing > 0 && (
            <Banner tone="warning" compact>
              {missing} item{missing === 1 ? " is" : "s are"} no longer in your inventory and will be left out.
            </Banner>
          )}

          {lines.length === 0 ? (
            <EmptyState icon={ReceiptText} title="Nothing on the bill yet" description="Add every item from the paper bill, then save it once." className="py-8" />
          ) : (
            <div className="space-y-3">
              {lines.map((line, index) => (
                <BillLine
                  key={line.key}
                  line={line}
                  item={itemById.get(line.itemId) as BillItem}
                  errors={{
                    enteredQty: errors[`lines[${index}].enteredQty`],
                    enteredUnit: errors[`lines[${index}].enteredUnit`],
                    totalCost: errors[`lines[${index}].totalCost`],
                  }}
                  onChange={(patch) => {
                    clearErrors(`lines[${index}]`);
                    draft.updateLine(line.key, patch);
                  }}
                  // Errors are filed by position, so they mean nothing once the lines move.
                  onDuplicate={() => {
                    clearErrors("lines");
                    draft.duplicateLine(line.key);
                  }}
                  onRemove={() => {
                    clearErrors("lines");
                    draft.removeLine(line.key);
                  }}
                />
              ))}
            </div>
          )}

          {errors.lines && (
            <p role="alert" className="px-1 text-sm text-danger">
              {errors.lines}
            </p>
          )}
          <Button variant="outline" size="lg" className="w-full lg:max-w-md" startIcon={<Plus className="h-5 w-5" />} onClick={() => setPicking(true)}>
            Add items
          </Button>
          {paper !== null && lines.length > 0 && difference !== 0 && (
            <Banner tone="warning" compact role="status">
              The items add up to {formatMoney(total)}, which is {formatMoney(Math.abs(difference))} {difference > 0 ? "less" : "more"} than the paper bill.
            </Banner>
          )}
        </PageBody>

        {lines.length > 0 && (
          <FloatingBar>
            <Button type="submit" size="lg" className="mx-auto flex w-full shadow-2 lg:max-w-md" isLoading={isPending}>
              Save bill · {formatMoney(total)}
            </Button>
          </FloatingBar>
        )}
      </form>

      <ItemPicker
        open={picking && !creating.open}
        onOpenChange={setPicking}
        items={items}
        products={products}
        onBill={new Set(lines.map((l) => l.itemId))}
        onPick={(itemId) => {
          clearErrors("lines");
          draft.addItems([{ itemId }]);
        }}
        onCreate={(name) => setCreating((s) => ({ open: true, key: s.key + 1, name: capsName(name) }))}
      />
      <ItemFormSheet
        key={creating.key}
        open={creating.open}
        onOpenChange={(open) => setCreating((s) => ({ ...s, open }))}
        initialName={creating.name}
        onCreated={(itemId) => draft.addItems([{ itemId }])}
      />
      <ConfirmSheet
        open={discarding}
        onOpenChange={setDiscarding}
        title="Discard this bill?"
        description="Everything typed on it is removed from this phone. Nothing has been saved yet."
        confirmLabel="Discard"
        cancelLabel="Keep it"
        destructive
        onConfirm={() => {
          draft.clear();
          setErrors({});
          setTypingSupplier(false);
          setDiscarding(false);
        }}
      />
    </>
  );
}
