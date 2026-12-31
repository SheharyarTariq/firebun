"use client";

import { Copy, Trash2 } from "lucide-react";
import Button from "@/components/common/Button";
import Card from "@/components/common/Card";
import Input from "@/components/common/Input";
import Select from "@/components/common/Select";
import type { BillItem } from "@/server/inventory/bills";
import { entryQtyToBase, entryUnitLabel, entryUnitOptions, formatMoney, formatMoneyExact, type EntryUnit } from "@/utils/helper";
import PriceCheck from "../../price-check";
import type { DraftLine, PriceMode } from "../draft-store";
import { lineTotal, lineUnit, typedNumber } from "../line";

interface BillLineProps {
  line: DraftLine;
  item: BillItem;
  errors: { enteredQty?: string; enteredUnit?: string; totalCost?: string };
  onChange: (patch: Partial<Omit<DraftLine, "key" | "itemId">>) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}

/** One item on the bill: how much, and what it cost — as a line total or a price each. */
export default function BillLine({ line, item, errors, onChange, onDuplicate, onRemove }: BillLineProps) {
  const unit = lineUnit(line, item);
  const unitName = entryUnitLabel(item, unit);
  const qty = typedNumber(line.qty);
  const total = lineTotal(line);
  const qtyBase = qty !== null && qty > 0 ? entryQtyToBase(item, qty, unit) : 0;
  const complete = qtyBase > 0 && total !== null;

  return (
    <Card className="space-y-3">
      <div className="-my-1 flex items-center gap-1">
        <p className="min-w-0 flex-1 truncate font-semibold">{item.name}</p>
        <Button size="icon" variant="ghost" className="text-muted" aria-label={`Add ${item.name} again`} onClick={onDuplicate}>
          <Copy className="h-4 w-4" />
        </Button>
        <Button size="icon" variant="ghost" className="-mr-2 text-danger" aria-label={`Remove ${item.name}`} onClick={onRemove}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="grid grid-cols-[1fr_8rem] items-start gap-2">
          <Input
            aria-label={`Quantity of ${item.name}`}
            inputMode="decimal"
            placeholder="Quantity"
            value={line.qty}
            onChange={(e) => onChange({ qty: e.target.value })}
            error={errors.enteredQty}
          />
          <Select
            aria-label={`Unit of ${item.name}`}
            options={entryUnitOptions(item)}
            value={unit}
            onChange={(e) => onChange({ unit: e.target.value as EntryUnit })}
            error={errors.enteredUnit}
          />
        </div>
        <div className="grid grid-cols-[1fr_8rem] items-start gap-2">
          <Input
            aria-label={`Price of ${item.name}`}
            inputMode="decimal"
            placeholder="Rs"
            value={line.price}
            onChange={(e) => onChange({ price: e.target.value })}
            error={errors.totalCost}
          />
          <Select
            aria-label={`Price of ${item.name} is for`}
            options={[
              { value: "total", label: "in total" },
              { value: "unit", label: `per ${unitName}` },
            ]}
            value={line.priceMode}
            onChange={(e) => onChange({ priceMode: e.target.value as PriceMode })}
          />
        </div>
      </div>
      {complete && (
        <p className="text-label text-muted tabular-nums">
          {line.priceMode === "unit" ? `= ${formatMoney(total)}` : `= ${formatMoneyExact(total / (qty as number))} per ${unitName}`}
        </p>
      )}
      <PriceCheck unitCost={complete ? total / qtyBase : null} last={item.last} displayUnit={item.displayUnit} />
    </Card>
  );
}
