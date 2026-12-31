"use client";

import { useMemo, useState, useTransition } from "react";
import { Check, Plus, Search } from "lucide-react";
import toast from "react-hot-toast";
import { addProductsAction } from "@/app/(app)/(admin)/inventory/actions";
import BottomSheet from "@/components/common/BottomSheet";
import Button from "@/components/common/Button";
import Card from "@/components/common/Card";
import Input from "@/components/common/Input";
import ListRow from "@/components/common/ListRow";
import SectionHeading from "@/components/common/SectionHeading";
import type { ShopProduct } from "@/server/catalog/queries";
import type { BillItem } from "@/server/inventory/bills";
import { callAction } from "@/utils/call-action";
import { capsName, describePack, formatBusinessDate, formatCostPerUnit } from "@/utils/helper";

interface ItemPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: BillItem[];
  /** Common-list products the shop does not stock yet. */
  products: ShopProduct[];
  onBill: Set<number>;
  onPick: (itemId: number) => void;
  /** Nothing by that name anywhere: the parent opens the new-item form with it. */
  onCreate: (name: string) => void;
}

/** With a search typed, a handful of the common list is enough to spot the right one. */
const MAX_PRODUCTS = 20;

/**
 * Stays open while items are ticked, so a bill's items go on in one pass. The regulars come
 * first; a product the shop never stocked is put on its shelf and on the bill in one tap.
 */
export default function ItemPicker({ open, onOpenChange, items, products, onBill, onPick, onCreate }: ItemPickerProps) {
  const [query, setQuery] = useState("");
  const [addingId, setAddingId] = useState<number | null>(null);
  const [, startTransition] = useTransition();

  const q = query.trim().toLowerCase();
  const mine = useMemo(
    () => items.filter((i) => q === "" || i.name.toLowerCase().includes(q)).sort((a, b) => b.bought - a.bought || a.name.localeCompare(b.name)),
    [items, q]
  );
  const others = q === "" ? [] : products.filter((p) => `${p.name} ${p.brand ?? ""}`.toLowerCase().includes(q)).slice(0, MAX_PRODUCTS);
  const typed = capsName(query);
  const known = items.some((i) => i.name === typed) || products.some((p) => p.name === typed);

  const pickProduct = (product: ShopProduct) => {
    setAddingId(product.id);
    startTransition(async () => {
      const result = await callAction(addProductsAction([product.id]));
      setAddingId(null);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const { added, already } = result.data;
      // Put on the shelf a moment ago (another phone) is as good as added now.
      const item = added[0] ?? already.find((a) => a.isActive);
      if (item) onPick(item.id);
      else toast.error(`${already[0]?.name ?? product.name} is archived in your inventory. Turn it back on first.`);
      setQuery("");
    });
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Add items to the bill"
      footer={
        <Button size="lg" variant="secondary" className="w-full" onClick={() => onOpenChange(false)}>
          {onBill.size > 0 ? `Done · ${onBill.size} on the bill` : "Close"}
        </Button>
      }
    >
      <div className="space-y-3">
        <Input
          type="search"
          placeholder="Search items"
          data-autofocus="true"
          startIcon={<Search className="h-5 w-5" />}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        {mine.length > 0 && (
          <section className="space-y-1.5">
            <SectionHeading className="px-1">Your items</SectionHeading>
            <Card className="divide-y divide-border p-0">
              {mine.map((item) => {
                const on = onBill.has(item.id);
                return (
                  <ListRow
                    key={item.id}
                    dense
                    disabled={on}
                    onClick={() => onPick(item.id)}
                    trailing={on ? <Check aria-label="On the bill" className="h-5 w-5 shrink-0 text-success" /> : <Plus aria-hidden className="h-5 w-5 shrink-0 text-muted" />}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{item.name}</span>
                      <span className="block truncate text-label text-muted">
                        {item.last
                          ? `Last ${formatCostPerUnit(item.last.unitCost, item.displayUnit)} · ${formatBusinessDate(item.last.purchaseDate, "d MMM")}`
                          : "Not bought yet"}
                      </span>
                    </span>
                  </ListRow>
                );
              })}
            </Card>
          </section>
        )}

        {others.length > 0 && (
          <section className="space-y-1.5">
            <SectionHeading className="px-1">From the product list</SectionHeading>
            <Card className="divide-y divide-border p-0">
              {others.map((p) => (
                <ListRow
                  key={p.id}
                  dense
                  disabled={addingId !== null}
                  onClick={() => pickProduct(p)}
                  trailing={<span className="text-label text-muted">{addingId === p.id ? "Adding…" : "New to you"}</span>}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{p.name}</span>
                    <span className="block truncate text-label text-muted">{describePack(p) ?? `by the ${p.displayUnit}`}</span>
                  </span>
                </ListRow>
              ))}
            </Card>
          </section>
        )}

        {mine.length === 0 && others.length === 0 && (
          <p className="py-4 text-center text-sm text-muted">
            {q === "" ? "Your shelf is empty. Search for what you bought." : "Nothing by that name yet."}
          </p>
        )}
        {q !== "" && !known && (
          <Button variant="outline" className="w-full" startIcon={<Plus className="h-4 w-4" />} onClick={() => onCreate(typed)}>
            <span className="truncate">Add “{typed}” as a new item</span>
          </Button>
        )}
      </div>
    </BottomSheet>
  );
}
