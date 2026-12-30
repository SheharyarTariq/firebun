"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, List, Plus, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import {
  createCategoryAction,
  createMenuItemAction,
  deleteMenuItemAction,
  updateMenuItemAction,
} from "@/app/(app)/(admin)/menu/actions";
import BottomSheet from "@/components/common/BottomSheet";
import Button from "@/components/common/Button";
import Chips from "@/components/common/Chips";
import Card from "@/components/common/Card";
import ConfirmSheet from "@/components/common/ConfirmSheet";
import ListRow from "@/components/common/ListRow";
import SectionHeading from "@/components/common/SectionHeading";
import Input from "@/components/common/Input";
import ItemPicture from "@/components/common/ItemPicture";
import Select from "@/components/common/Select";
import Textarea from "@/components/common/Textarea";
import Toggle from "@/components/common/Toggle";
import type { MenuCategory, MenuItem, MenuItemKind } from "@/db/schema";
import type { DealUsage } from "@/server/menu/queries";
import { callAction } from "@/utils/call-action";
import { foodImageLabel, suggestFoodImage } from "@/utils/food-images";
import { capsName, DEFAULT_SIZE, parseNumberInput } from "@/utils/helper";
import { routes } from "@/utils/routes";
import { validateAndSetErrors } from "@/utils/validation";
import PictureSheet from "../picture-sheet";
import { createMenuItemSchema, updateMenuItemSchema } from "../schema";

interface ItemFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: MenuCategory[];
  /** Present when editing; sizes are then managed on the item page. */
  item?: MenuItem;
  /**
   * Editing only: what a delete costs, and the one thing that still refuses it. Sold lines no
   * longer block — they keep their own snapshots — so they are stated as a consequence; a deal
   * offering this item is live configuration and does block.
   */
  deleteBlock?: { orderLines: number; dealUsages: DealUsage[]; sizes: number; recipeLines: number };
}

interface VariantRow {
  key: number;
  name: string;
  price: string;
}

/** Chosen in the category dropdown to type a new one instead of picking. */
const NEW_CATEGORY = "__new__";

const SIZE_TEMPLATES: { label: string; sizes: string[] }[] = [
  { label: "Single price", sizes: [DEFAULT_SIZE] },
  { label: "S / M / L / XL", sizes: ["S", "M", "L", "XL"] },
  { label: "S / L", sizes: ["S", "L"] },
];

let rowKey = 0;
const makeRows = (names: string[]): VariantRow[] =>
  names.map((name) => ({ key: rowKey++, name, price: "" }));

/** Parents remount this with a new `key` on each open so the form starts fresh. */
export default function ItemFormSheet({ open, onOpenChange, categories, item, deleteBlock }: ItemFormSheetProps) {
  const router = useRouter();
  const isEdit = Boolean(item);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const activeCategories = categories.filter((c) => c.isActive || c.id === item?.categoryId);

  const [name, setName] = useState(item?.name ?? "");
  const [categoryId, setCategoryId] = useState<string>(
    item ? String(item.categoryId) : String(activeCategories[0]?.id ?? "")
  );
  const [kind, setKind] = useState<MenuItemKind>(item?.kind ?? "single");
  const [description, setDescription] = useState(item?.description ?? "");
  const [rows, setRows] = useState<VariantRow[]>(() => makeRows([DEFAULT_SIZE]));
  const [isActive, setIsActive] = useState(item?.isActive ?? true);
  const [isAvailable, setIsAvailable] = useState(item?.isAvailable ?? true);
  const [showOnPublicMenu, setShowOnPublicMenu] = useState(item?.showOnPublicMenu ?? true);
  // Undefined until somebody picks: a new item then follows its name ("ZINGER BURGER" gets the
  // burger) as it is typed, and a saved item keeps the picture it has.
  const [pickedImage, setPickedImage] = useState<string | null | undefined>(undefined);
  const [pickingImage, setPickingImage] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isPending, startTransition] = useTransition();

  // With no categories yet there is nothing to pick, so the sheet opens on the name field.
  const [creatingCategory, setCreatingCategory] = useState(activeCategories.length === 0);
  const [newCategory, setNewCategory] = useState("");
  const [categoryPending, setCategoryPending] = useState(false);
  const newCategoryId = useId();

  const suggestedImage = item
    ? null
    : suggestFoodImage({
        name,
        kind,
        description,
        categoryName: name.trim() ? activeCategories.find((c) => String(c.id) === categoryId)?.name : undefined,
      });
  const imageUrl = pickedImage !== undefined ? pickedImage : (item?.imageUrl ?? suggestedImage);

  const handleAddCategory = () => {
    const value = newCategory.trim();
    if (!value) {
      setErrors((prev) => ({ ...prev, categoryId: "Type a category name" }));
      return;
    }
    setCategoryPending(true);
    startTransition(async () => {
      const result = await callAction(createCategoryAction({ name: value }));
      setCategoryPending(false);
      if (!result.ok) {
        setErrors((prev) => ({ ...prev, categoryId: result.error }));
        return;
      }
      // The server saves it in capitals, so "burgers" comes back as the BURGERS we select here.
      setCategoryId(String(result.data.id));
      setNewCategory("");
      setCreatingCategory(false);
      clearError("categoryId");
      toast.success("Category added");
    });
  };

  const clearError = (field: string) => {
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: "" }));
  };

  const updateRow = (key: number, patch: Partial<VariantRow>) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    clearError("variants");
  };

  const handleSubmit = async () => {
    // A category typed but not added yet would otherwise fail as "Pick a category".
    if (creatingCategory && !categoryId) {
      setErrors((prev) => ({
        ...prev,
        categoryId: newCategory.trim() ? "Tap Add to create this category first" : "Type a category name and tap Add",
      }));
      return;
    }

    if (item) {
      const values = {
        categoryId: Number(categoryId),
        name,
        description: description.trim() || undefined,
        imageUrl,
        isActive,
        isAvailable,
        showOnPublicMenu,
      };
      if (!(await validateAndSetErrors(updateMenuItemSchema, values, setErrors))) return;
      startTransition(async () => {
        const result = await callAction(updateMenuItemAction(item.id, values));
        if (!result.ok) {
          if (result.fieldErrors) setErrors(result.fieldErrors);
          toast.error(result.error);
          return;
        }
        toast.success(`${capsName(name)} updated`);
        onOpenChange(false);
      });
      return;
    }

    const values = {
      categoryId: Number(categoryId),
      name,
      kind,
      description: description.trim() || undefined,
      imageUrl,
      // One size has no name field: it is the default size, which the bill and cart leave out.
      variants: rows.map((r) => ({ name: rows.length === 1 ? DEFAULT_SIZE : r.name, price: parseNumberInput(r.price) })),
    };
    if (!(await validateAndSetErrors(createMenuItemSchema, values, setErrors))) return;
    startTransition(async () => {
      const result = await callAction(createMenuItemAction(values));
      if (!result.ok) {
        if (result.fieldErrors) setErrors(result.fieldErrors);
        toast.error(result.error);
        return;
      }
      toast.success(kind === "deal" ? "Deal added — now add its slots" : "Item added — now add its recipe");
      onOpenChange(false);
      router.push(routes.ui.menuItemDetails(result.data.id));
    });
  };

  const variantsError =
    errors.variants ||
    Object.entries(errors).find(([k]) => k.startsWith("variants["))?.[1];

  const handleDelete = () => {
    if (!item) return;
    startTransition(async () => {
      const result = await callAction(deleteMenuItemAction(item.id));
      if (!result.ok) {
        toast.error(result.error);
        setConfirmDelete(false);
        return;
      }
      toast.success(`${item.name} deleted`);
      onOpenChange(false);
      router.push(routes.ui.menu);
    });
  };

  /** Hiding from the blocked sheet, so the way out is one tap instead of a hunt for the toggle. */
  const handleHide = () => {
    if (!item) return;
    startTransition(async () => {
      const result = await callAction(
        updateMenuItemAction(item.id, {
          categoryId: item.categoryId,
          name: item.name,
          description: item.description ?? undefined,
          imageUrl: item.imageUrl,
          isActive: false,
          isAvailable: item.isAvailable,
          showOnPublicMenu: item.showOnPublicMenu,
        })
      );
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`${item.name} hidden from the menu`);
      setConfirmDelete(false);
      onOpenChange(false);
      router.push(routes.ui.menu);
    });
  };

  const dealUsages = deleteBlock?.dealUsages ?? [];
  const blockedReason = !deleteBlock
    ? null
    : dealUsages.length > 0
      ? `${dealUsages.length === 1 ? "A deal offers" : `${dealUsages.length} deals offer`} it. Remove it from ${dealUsages.length === 1 ? "that deal" : "them"} to delete it, or hide it from the counter.`
      : null;

  // Deleting an item is far bigger than deleting one size, so the confirmation counts what
  // goes with it and says plainly what past orders keep. Built as whole sentences: an item
  // that was never sold, or has no recipe, must still read properly.
  const goesWithIt = [
    deleteBlock && deleteBlock.sizes > 0 ? `${deleteBlock.sizes} size${deleteBlock.sizes === 1 ? "" : "s"}` : null,
    deleteBlock && deleteBlock.recipeLines > 0
      ? `${deleteBlock.recipeLines} recipe line${deleteBlock.recipeLines === 1 ? "" : "s"}`
      : null,
  ]
    .filter(Boolean)
    .join(" and ");
  const deleteDescription = [
    deleteBlock && deleteBlock.orderLines > 0
      ? `It has been sold ${deleteBlock.orderLines === 1 ? "once" : `${deleteBlock.orderLines} times`} — those bills keep their name and price.`
      : null,
    goesWithIt ? `Its ${goesWithIt} are deleted with it.` : null,
    "This cannot be undone.",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <>
    {item && (
      <ConfirmSheet
        open={confirmDelete}
        onOpenChange={(next) => !next && setConfirmDelete(false)}
        title={blockedReason ? `${item.name} can’t be deleted` : `Delete ${item.name}?`}
        description={blockedReason ?? deleteDescription}
        confirmLabel={blockedReason ? "OK" : "Delete"}
        cancelLabel={blockedReason ? "Not now" : "Cancel"}
        destructive={!blockedReason}
        isLoading={isPending}
        onConfirm={blockedReason ? () => setConfirmDelete(false) : handleDelete}
        alternative={blockedReason ? { label: "Hide instead", onConfirm: handleHide, isLoading: isPending } : undefined}
      >
        {blockedReason && dealUsages.length > 0 && (
          <div className="space-y-1">
            <SectionHeading>Offered in</SectionHeading>
            <Card className="divide-y divide-border p-0">
              {dealUsages.map((d) => (
                <ListRow key={`${d.dealItemId}-${d.slotLabel}`} href={routes.ui.menuItemDetails(d.dealItemId)} dense trailing="chevron">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{d.dealName}</span>
                    <span className="block text-xs text-muted">
                      {d.slotLabel}
                      {!d.isLive && " · hidden"}
                    </span>
                  </span>
                </ListRow>
              ))}
            </Card>
          </div>
        )}
      </ConfirmSheet>
    )}
    <PictureSheet
      open={open && pickingImage}
      onOpenChange={(next) => !next && setPickingImage(false)}
      value={imageUrl}
      onPick={(path) => {
        setPickedImage(path);
        setPickingImage(false);
      }}
    />
    <BottomSheet
      onSubmit={handleSubmit}
      open={open && !confirmDelete && !pickingImage}
      onOpenChange={onOpenChange}
      guardUnsaved
      dirty={pickedImage !== undefined && pickedImage !== (item?.imageUrl ?? null)}
      title={isEdit ? "Edit item" : kind === "deal" ? "New deal" : "New menu item"}
      footer={
        <div className="flex gap-2">
          {isEdit && (
            <Button variant="outline" size="lg" aria-label="Delete item" className="px-4 text-danger" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="h-5 w-5" />
            </Button>
          )}
          <Button size="lg" className="flex-1" isLoading={isPending} type="submit">
            {isEdit ? "Save" : "Add to menu"}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {!isEdit && (
          <div className="space-y-2">
            <Chips<MenuItemKind>
              label="Type"
              value={kind}
              onChange={(next) => {
                setKind(next);
                if (next === "deal") setRows(makeRows([DEFAULT_SIZE]));
              }}
              options={[
                { value: "single", label: "Item" },
                { value: "deal", label: "Deal (bundle)" },
              ]}
            />
          </div>
        )}

        <Input
          label="Name"
          placeholder={kind === "deal" ? "e.g. Deal 9" : "e.g. Zinger Burger"}
          autoComplete="off"
          caps
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            clearError("name");
          }}
          error={errors.name}
        />

        <div>
          <p className="mb-1.5 text-sm font-medium">Picture</p>
          <div className="flex items-center gap-3">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-field border border-border bg-surface-raised text-muted">
              {imageUrl ? <ItemPicture src={imageUrl} className="h-11 w-11" /> : <ImagePlus aria-hidden className="h-6 w-6" />}
            </span>
            <p className="min-w-0 flex-1 text-sm">
              {imageUrl ? foodImageLabel(imageUrl) : <span className="text-muted">No picture</span>}
              {imageUrl && imageUrl === suggestedImage && pickedImage === undefined && (
                <span className="block text-xs text-muted">Chosen from the name</span>
              )}
            </p>
            <Button variant="outline" size="sm" onClick={() => setPickingImage(true)}>
              {imageUrl ? "Change" : "Choose picture"}
            </Button>
          </div>
          {errors.imageUrl && <p className="mt-1 text-xs text-danger">{errors.imageUrl}</p>}
        </div>

        {creatingCategory ? (
          <div>
            {/* The way back sits beside the label, where the eye lands when the field swaps. */}
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label htmlFor={newCategoryId} className="text-sm font-medium">
                New category
              </label>
              {activeCategories.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  startIcon={<List className="h-4 w-4" />}
                  onClick={() => {
                    setCreatingCategory(false);
                    clearError("categoryId");
                  }}
                >
                  Choose existing
                </Button>
              )}
            </div>
            <div className="flex items-start gap-2">
              <Input
                id={newCategoryId}
                placeholder="e.g. Burgers"
                autoComplete="off"
                caps
                value={newCategory}
                onChange={(e) => {
                  setNewCategory(e.target.value);
                  clearError("categoryId");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddCategory();
                  }
                }}
                error={errors.categoryId}
                hint={activeCategories.length === 0 ? "Categories group the counter screen — Burgers, Pizza, Drinks…" : undefined}
                containerClassName="flex-1"
              />
              <Button className="h-12 shrink-0" isLoading={categoryPending} onClick={handleAddCategory}>
                Add
              </Button>
            </div>
          </div>
        ) : (
          <Select
            label="Category"
            options={[
              ...activeCategories.map((c) => ({ value: String(c.id), label: c.name })),
              { value: NEW_CATEGORY, label: "+ New category…" },
            ]}
            placeholder="Pick a category"
            value={categoryId}
            onChange={(e) => {
              if (e.target.value === NEW_CATEGORY) {
                setCreatingCategory(true);
                clearError("categoryId");
                return;
              }
              setCategoryId(e.target.value);
              clearError("categoryId");
            }}
            error={errors.categoryId}
          />
        )}

        <Textarea
          label={kind === "deal" ? "What's included (shown on the bill)" : "Description (optional)"}
          placeholder={
            kind === "deal" ? "e.g. 1 Zinger Burger, 1 Regular Fries, 1 Regular Drink" : "For the future website"
          }
          rows={2}
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            clearError("description");
          }}
          error={errors.description}
        />

        {!isEdit && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">{kind === "deal" ? "Price" : "Sizes & prices"}</span>
              {kind === "single" && (
                <Select
                  aria-label="Size template"
                  options={SIZE_TEMPLATES.map((t) => ({ value: t.label, label: t.label }))}
                  placeholder="Template"
                  containerClassName="w-40"
                  className="h-11 text-sm"
                  value=""
                  onChange={(e) => {
                    const template = SIZE_TEMPLATES.find((t) => t.label === e.target.value);
                    if (template) setRows(makeRows(template.sizes));
                  }}
                />
              )}
            </div>

            <div className="space-y-2">
              {rows.map((row, index) => (
                <div key={row.key} className="flex items-start gap-2">
                  {kind === "single" && rows.length > 1 && (
                    <Input
                      aria-label="Size name"
                      placeholder="Size"
                      caps
                      value={row.name}
                      onChange={(e) => updateRow(row.key, { name: e.target.value })}
                      containerClassName="w-28"
                    />
                  )}
                  <Input
                    aria-label="Price"
                    inputMode="decimal"
                    placeholder="Price (Rs)"
                    value={row.price}
                    onChange={(e) => updateRow(row.key, { price: e.target.value })}
                    containerClassName="flex-1"
                  />
                  {kind === "single" && rows.length > 1 && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${row.name || `size ${index + 1}`}`}
                      className="h-12 text-danger"
                      onClick={() => setRows((prev) => prev.filter((r) => r.key !== row.key))}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
            {variantsError && <p className="text-xs text-danger">{variantsError}</p>}
            {kind === "single" && (
              <Button
                variant="outline"
                size="sm"
                startIcon={<Plus className="h-4 w-4" />}
                onClick={() => setRows((prev) => [...prev, ...makeRows([""])])}
              >
                Add size
              </Button>
            )}
          </div>
        )}

        {isEdit && (
          <div className="space-y-2">
            <Toggle
              label="Available"
              description="Off = sold out; hidden from the counter until switched back on."
              checked={isAvailable}
              onChange={setIsAvailable}
            />
            <Toggle
              label="On the menu"
              description="Off = removed from the menu entirely (past orders keep it)."
              checked={isActive}
              onChange={setIsActive}
            />
            <Toggle
              label="Show on website"
              description="For the public landing page later."
              checked={showOnPublicMenu}
              onChange={setShowOnPublicMenu}
            />
          </div>
        )}
      </div>
    </BottomSheet>
    </>
  );
}
