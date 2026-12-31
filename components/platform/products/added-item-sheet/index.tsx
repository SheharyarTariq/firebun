"use client";

import { useMemo, useState, useTransition } from "react";
import { EyeOff, Link2, ListPlus, RotateCcw, Search } from "lucide-react";
import toast from "react-hot-toast";
import { matchItemsAction, setItemsSkippedAction } from "@/app/platform/actions";
import BottomSheet from "@/components/common/BottomSheet";
import Button from "@/components/common/Button";
import Card from "@/components/common/Card";
import Input from "@/components/common/Input";
import ListRow from "@/components/common/ListRow";
import type { CatalogProductRow, UnmatchedItem } from "@/server/catalog/queries";
import { callAction } from "@/utils/call-action";
import { describePack } from "@/utils/helper";
import { PRODUCT_CATEGORY_LABELS } from "@/utils/products";

interface AddedItemSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: UnmatchedItem;
  products: CatalogProductRow[];
  onPromote: () => void;
}

const wordsOf = (name: string) => name.split(/[^A-Z0-9]+/).filter((w) => w.length > 1);

/** What to do with an item shops typed themselves: list it, match it, or leave it out. */
export default function AddedItemSheet({ open, onOpenChange, item, products, onPromote }: AddedItemSheetProps) {
  const [matching, setMatching] = useState(false);
  const [query, setQuery] = useState("");
  const [isPending, startTransition] = useTransition();
  const group = { name: item.name, baseUnit: item.baseUnit };

  // Only products counted the same way can be matched; those sharing words come first.
  const options = useMemo(() => {
    const mine = wordsOf(item.name);
    const q = query.trim().toUpperCase();
    return products
      .filter((p) => p.baseUnit === item.baseUnit && (q === "" || `${p.name} ${p.brand ?? ""}`.includes(q)))
      .map((p) => ({ p, shared: wordsOf(p.name).filter((w) => mine.includes(w)).length }))
      .sort((a, b) => b.shared - a.shared || a.p.name.localeCompare(b.p.name))
      .map(({ p }) => p);
  }, [products, item, query]);

  const run = (action: () => Promise<{ ok: true } | { ok: false; error: string }>, message: string) => {
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(message);
      onOpenChange(false);
    });
  };

  return (
    <>
      <BottomSheet
        open={open && !matching}
        onOpenChange={onOpenChange}
        title={item.name}
        description={`Typed by ${item.shopNames.join(", ")}`}
      >
        <div className="space-y-2">
          <Button size="lg" className="w-full justify-start" startIcon={<ListPlus className="h-5 w-5" />} disabled={isPending} onClick={onPromote}>
            Add to common list
          </Button>
          <Button
            variant="outline"
            size="lg"
            className="w-full justify-start"
            startIcon={<Link2 className="h-5 w-5 text-muted" />}
            disabled={isPending}
            onClick={() => setMatching(true)}
          >
            Match to a product
          </Button>
          <Button
            variant="outline"
            size="lg"
            className="w-full justify-start"
            startIcon={item.skipped ? <RotateCcw className="h-5 w-5 text-muted" /> : <EyeOff className="h-5 w-5 text-muted" />}
            isLoading={isPending}
            onClick={() =>
              run(() => callAction(setItemsSkippedAction(group, !item.skipped)), item.skipped ? `${item.name} is back in the list to check` : `${item.name} skipped`)
            }
          >
            {item.skipped ? "Bring back" : "Skip"}
          </Button>
          <p className="px-1 pt-1 text-label text-muted">None of these change anything in the shop itself.</p>
        </div>
      </BottomSheet>

      <BottomSheet
        open={open && matching}
        onOpenChange={(next) => !next && setMatching(false)}
        title={`What is ${item.name}?`}
        description="Pick the product it is. From then on they add up as one."
      >
        <div className="space-y-3">
          <Input type="search" placeholder="Search products" startIcon={<Search className="h-5 w-5" />} value={query} onChange={(e) => setQuery(e.target.value)} />
          {options.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">No product counted this way matches. Add it to the common list instead.</p>
          ) : (
            <Card className="divide-y divide-border p-0">
              {options.map((p) => (
                <ListRow
                  key={p.id}
                  dense
                  disabled={isPending}
                  trailing="chevron"
                  onClick={() => run(() => callAction(matchItemsAction(group, p.id)), `${item.name} is ${p.name}`)}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{p.name}</span>
                    <span className="block truncate text-label text-muted">
                      {[PRODUCT_CATEGORY_LABELS[p.category], describePack(p), p.isActive ? null : "hidden"].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </ListRow>
              ))}
            </Card>
          )}
        </div>
      </BottomSheet>
    </>
  );
}
