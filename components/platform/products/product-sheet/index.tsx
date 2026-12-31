"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { createProductAction, deleteProductAction, unmatchItemsAction, updateProductAction } from "@/app/platform/actions";
import BottomSheet from "@/components/common/BottomSheet";
import Button from "@/components/common/Button";
import Card from "@/components/common/Card";
import ConfirmSheet from "@/components/common/ConfirmSheet";
import Input from "@/components/common/Input";
import ListRow from "@/components/common/ListRow";
import SectionHeading from "@/components/common/SectionHeading";
import Select from "@/components/common/Select";
import Toggle from "@/components/common/Toggle";
import type { ProductCategory } from "@/db/schema/catalog";
import type { CatalogProductRow, LinkedName, UnmatchedItem } from "@/server/catalog/queries";
import { callAction } from "@/utils/call-action";
import { type BaseUnit, capsName, DEFAULT_PACK_LABEL, DISPLAY_UNITS_FOR_BASE, type DisplayUnit, fromBaseQty, unitFactor } from "@/utils/helper";
import { guessProductCategory, PRODUCT_CATEGORY_OPTIONS } from "@/utils/products";
import { validateAndSetErrors } from "@/utils/validation";
import { productSchema, type ProductFormInput } from "../../schema";

const BASE_UNIT_OPTIONS = [
  { value: "g", label: "Weight" },
  { value: "ml", label: "Volume" },
  { value: "pcs", label: "Pieces" },
];

interface ProductSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Editing this product. */
  product?: CatalogProductRow;
  /** Adding one out of what shops typed: fills the form in, and those items are matched to it. */
  from?: UnmatchedItem;
  /** What shops call this product, when it is not the product's own name. */
  otherNames?: LinkedName[];
}

/** The parent remounts this with a new `key` per open so the form starts fresh. */
export default function ProductSheet({ open, onOpenChange, product, from, otherNames = [] }: ProductSheetProps) {
  const start = product ?? from;
  const [name, setName] = useState(start?.name ?? "");
  const [brand, setBrand] = useState(product?.brand ?? "");
  const [category, setCategory] = useState<ProductCategory>(product?.category ?? (from ? guessProductCategory(from.name) : "other"));
  const [baseUnit, setBaseUnit] = useState<BaseUnit>(start?.baseUnit ?? "g");
  const [displayUnit, setDisplayUnit] = useState<DisplayUnit>(start?.displayUnit ?? "kg");
  const [packSize, setPackSize] = useState(start?.packSize ? String(fromBaseQty(start.packSize, start.displayUnit)) : "");
  const [packLabel, setPackLabel] = useState(start?.packLabel ?? "");
  const [isActive, setIsActive] = useState(product?.isActive ?? true);
  const [deleting, setDeleting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isPending, startTransition] = useTransition();

  const clearError = (field: string) => errors[field] && setErrors((prev) => ({ ...prev, [field]: "" }));
  /** Quantities already recorded are in this unit. */
  const unitLocked = Boolean(from) || (product?.items ?? 0) > 0;

  // The pack is typed in the display unit, so switching re-expresses it (2 kg becomes 2000 g).
  const handleDisplayUnitChange = (next: DisplayUnit) => {
    if (packSize.trim() !== "" && Number.isFinite(Number(packSize))) {
      setPackSize(String(Number(((Number(packSize) * unitFactor(displayUnit)) / unitFactor(next)).toPrecision(12))));
    }
    setDisplayUnit(next);
  };

  const handleSubmit = async () => {
    const pack = packSize.trim() === "" ? null : Number(packSize) * unitFactor(displayUnit);
    const values: ProductFormInput = {
      name,
      brand: brand.trim() || null,
      category,
      baseUnit,
      displayUnit,
      packSize: pack,
      packLabel: pack === null ? null : packLabel.trim() || DEFAULT_PACK_LABEL,
      isActive,
    };
    if (!(await validateAndSetErrors(productSchema, values, setErrors))) return;
    startTransition(async () => {
      const group = from && { name: from.name, baseUnit: from.baseUnit };
      const result = product ? await callAction(updateProductAction(product.id, values)) : await callAction(createProductAction(values, group));
      if (!result.ok) {
        if (result.fieldErrors) setErrors(result.fieldErrors);
        toast.error(result.error);
        return;
      }
      toast.success(product ? `${capsName(name)} saved` : `${capsName(name)} is in the list for every shop`);
      onOpenChange(false);
    });
  };

  const handleDelete = () => {
    if (!product) return;
    startTransition(async () => {
      const result = await callAction(deleteProductAction(product.id));
      setDeleting(false);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`${product.name} deleted`);
      onOpenChange(false);
    });
  };

  const handleUnmatch = (other: LinkedName) => {
    startTransition(async () => {
      const result = await callAction(unmatchItemsAction(other.productId, other.name));
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`${other.name} is back under Added by shops`);
    });
  };

  return (
    <>
      {product && (
        <ConfirmSheet
          open={deleting}
          onOpenChange={setDeleting}
          title={`Delete ${product.name}?`}
          description="No shop stocks it, so nothing else changes."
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
        title={product ? "Edit product" : from ? "Add to common list" : "New product"}
        description={
          product
            ? product.shops > 0
              ? `${product.shops} shop${product.shops === 1 ? "" : "s"} stock it. Their own names and packs stay as they are.`
              : "No shop stocks it yet."
            : "Every shop can pick it from then on."
        }
        footer={
          <div className="flex gap-2">
            {product && product.items === 0 && (
              <Button variant="outline" size="lg" aria-label="Delete product" className="px-4 text-danger" onClick={() => setDeleting(true)}>
                <Trash2 className="h-5 w-5" />
              </Button>
            )}
            <Button size="lg" className="flex-1" isLoading={isPending} type="submit">
              {product ? "Save" : "Add to list"}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Input
            label="Name"
            caps
            autoComplete="off"
            data-autofocus={start ? undefined : "true"}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              clearError("name");
            }}
            error={errors.name}
            hint={from ? `Shops typed “${from.name}”. A tidier name here does not change theirs.` : undefined}
          />
          <div className="grid grid-cols-2 items-start gap-3">
            <Input
              label="Brand (optional)"
              caps
              autoComplete="off"
              value={brand}
              onChange={(e) => {
                setBrand(e.target.value);
                clearError("brand");
              }}
              error={errors.brand}
            />
            <Select
              label="Shelf"
              options={PRODUCT_CATEGORY_OPTIONS}
              value={category}
              onChange={(e) => setCategory(e.target.value as ProductCategory)}
              error={errors.category}
            />
          </div>
          <div className="grid grid-cols-2 items-start gap-3">
            <Select
              label="Counted by"
              options={BASE_UNIT_OPTIONS}
              value={baseUnit}
              disabled={unitLocked}
              onChange={(e) => {
                const next = e.target.value as BaseUnit;
                setBaseUnit(next);
                setDisplayUnit(DISPLAY_UNITS_FOR_BASE[next][0]);
                clearError("baseUnit");
              }}
              error={errors.baseUnit}
              hint={unitLocked ? "Fixed: shops have stock in it." : undefined}
            />
            <Select
              label="Shown in"
              options={DISPLAY_UNITS_FOR_BASE[baseUnit].map((u) => ({ value: u, label: u }))}
              value={displayUnit}
              onChange={(e) => handleDisplayUnitChange(e.target.value as DisplayUnit)}
              error={errors.displayUnit}
            />
          </div>
          <div className="grid grid-cols-2 items-start gap-3">
            <Input
              label={`Pack size (${displayUnit})`}
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              placeholder="None"
              value={packSize}
              onChange={(e) => {
                setPackSize(e.target.value);
                clearError("packSize");
              }}
              error={errors.packSize}
            />
            <Input
              label="Pack name"
              placeholder={DEFAULT_PACK_LABEL}
              autoCapitalize="none"
              autoComplete="off"
              disabled={packSize.trim() === ""}
              value={packLabel}
              onChange={(e) => {
                setPackLabel(e.target.value);
                clearError("packLabel");
              }}
              error={errors.packLabel}
            />
          </div>
          {product && (
            <Toggle label="In the list" description="Off = shops that stock it keep it, and nobody new can add it." checked={isActive} onChange={setIsActive} />
          )}
          {otherNames.length > 0 && (
            <div className="space-y-1">
              <SectionHeading>Shops also call it</SectionHeading>
              <Card className="divide-y divide-border p-0">
                {otherNames.map((other) => (
                  <ListRow
                    key={other.name}
                    dense
                    trailing={
                      <Button size="sm" variant="ghost" disabled={isPending} aria-label={`Undo match of ${other.name}`} onClick={() => handleUnmatch(other)}>
                        Undo match
                      </Button>
                    }
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{other.name}</span>
                      <span className="block text-label text-muted">
                        {other.shops} shop{other.shops === 1 ? "" : "s"}
                      </span>
                    </span>
                  </ListRow>
                ))}
              </Card>
            </div>
          )}
        </div>
      </BottomSheet>
    </>
  );
}
