"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PackageSearch, Plus, Search } from "lucide-react";
import toast from "react-hot-toast";
import { addProductsAction } from "@/app/(app)/(admin)/inventory/actions";
import Button from "@/components/common/Button";
import Card from "@/components/common/Card";
import { CheckMark } from "@/components/common/Checkbox";
import Chips from "@/components/common/Chips";
import EmptyState from "@/components/common/EmptyState";
import Input from "@/components/common/Input";
import ListRow from "@/components/common/ListRow";
import SectionHeading from "@/components/common/SectionHeading";
import FloatingBar from "@/components/layout/floating-bar";
import PageBody from "@/components/layout/page-body";
import PageHeader from "@/components/layout/page-header";
import type { ProductCategory } from "@/db/schema/catalog";
import type { ShopProduct } from "@/server/catalog/queries";
import { callAction } from "@/utils/call-action";
import { cn } from "@/utils/cn";
import { capsName, describePack } from "@/utils/helper";
import { PRODUCT_CATEGORY_OPTIONS } from "@/utils/products";
import { routes } from "@/utils/routes";
import ItemFormSheet from "../item-form-sheet";

interface AddProductsProps {
  products: ShopProduct[];
}

type Filter = ProductCategory | "all";

/**
 * Stocking the shelves from the common list: tick everything the shop buys, add it in one go.
 * Whatever is missing is typed as the shop's own item. New items start with no stock.
 */
export default function AddProducts({ products }: AddProductsProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [own, setOwn] = useState({ open: false, key: 0 });
  const [isPending, startTransition] = useTransition();

  const q = query.trim().toLowerCase();
  const shelves = useMemo(() => {
    const matches = products.filter(
      (p) => (filter === "all" || p.category === filter) && (q === "" || `${p.name} ${p.brand ?? ""}`.toLowerCase().includes(q))
    );
    return PRODUCT_CATEGORY_OPTIONS.map((c) => ({ ...c, products: matches.filter((p) => p.category === c.value) })).filter(
      (c) => c.products.length > 0
    );
  }, [products, filter, q]);
  // An exact hit means there is nothing to add by hand under that name.
  const exact = q !== "" && products.some((p) => p.name === capsName(query));

  const toggle = (id: number) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const handleAdd = () => {
    startTransition(async () => {
      const result = await callAction(addProductsAction([...picked]));
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const { added } = result.data;
      toast.success(added.length === 0 ? "You already have these" : `${added.length} item${added.length === 1 ? "" : "s"} added`);
      router.push(routes.ui.inventory);
    });
  };

  const openOwn = () => setOwn((s) => ({ open: true, key: s.key + 1 }));

  return (
    <>
      <PageHeader title="Add items" subtitle="Tick everything you buy" backHref={routes.ui.inventory} />
      <PageBody gap={3} className="pb-28">
        <Input
          type="search"
          placeholder="Search products"
          containerClassName="lg:max-w-md"
          startIcon={<Search className="h-5 w-5" />}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Chips<Filter>
          aria-label="Shelf"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All" },
            ...PRODUCT_CATEGORY_OPTIONS.filter((c) => products.some((p) => p.category === c.value)),
          ]}
        />

        {!exact && (
          <Button variant="outline" className="w-full lg:max-w-md" startIcon={<Plus className="h-4 w-4" />} onClick={openOwn}>
            <span className="truncate">{q === "" ? "Not in the list? Add your own" : `Add “${capsName(query)}” as your own`}</span>
          </Button>
        )}

        {shelves.length === 0 ? (
          <EmptyState
            icon={PackageSearch}
            title={products.length === 0 ? "No products in the list yet" : "Not in the list"}
            description="Add it as your own item: name it, pick its unit, and it is on your shelf."
            className="py-10"
          />
        ) : (
          shelves.map((shelf) => (
            <section key={shelf.value} className="space-y-2">
              <SectionHeading className="px-1">{shelf.label}</SectionHeading>
              <Card className="divide-y divide-border p-0">
                {shelf.products.map((p) => {
                  const on = picked.has(p.id);
                  const detail = [p.brand && !p.name.includes(p.brand) ? p.brand : null, describePack(p) ?? `by the ${p.displayUnit}`]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <ListRow
                      key={p.id}
                      dense
                      disabled={p.inShop}
                      onClick={() => toggle(p.id)}
                      pressed={p.inShop ? undefined : on}
                      trailing={
                        p.inShop ? (
                          <span className="text-label text-muted">In your list</span>
                        ) : (
                          <CheckMark checked={on} />
                        )
                      }
                    >
                      <span className="min-w-0 flex-1">
                        <span className={cn("block truncate font-medium", p.inShop && "text-muted")}>{p.name}</span>
                        <span className="block truncate text-label text-muted">{detail}</span>
                      </span>
                    </ListRow>
                  );
                })}
              </Card>
            </section>
          ))
        )}
      </PageBody>

      {picked.size > 0 && (
        <FloatingBar>
          <Button size="lg" className="mx-auto flex w-full shadow-2 lg:max-w-md" isLoading={isPending} onClick={handleAdd}>
            Add {picked.size} item{picked.size === 1 ? "" : "s"}
          </Button>
        </FloatingBar>
      )}

      <ItemFormSheet
        key={own.key}
        open={own.open}
        onOpenChange={(open) => setOwn((s) => ({ ...s, open }))}
        initialName={q === "" ? "" : capsName(query)}
        // Staying here keeps whatever is ticked; the new item is already on the shelf.
        onCreated={() => setQuery("")}
      />
    </>
  );
}
