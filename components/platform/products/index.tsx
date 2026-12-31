"use client";

import { useMemo, useState } from "react";
import { PackageCheck, PackageSearch, Plus, Search } from "lucide-react";
import Badge from "@/components/common/Badge";
import Button from "@/components/common/Button";
import Card from "@/components/common/Card";
import Chips from "@/components/common/Chips";
import EmptyState from "@/components/common/EmptyState";
import Input from "@/components/common/Input";
import ListRow from "@/components/common/ListRow";
import TabLinks from "@/components/common/TabLinks";
import PageBody from "@/components/layout/page-body";
import PageHeader from "@/components/layout/page-header";
import type { ProductCategory } from "@/db/schema/catalog";
import type { CatalogProductRow, LinkedName, UnmatchedItem } from "@/server/catalog/queries";
import { cn } from "@/utils/cn";
import { describePack, formatMoney } from "@/utils/helper";
import { PRODUCT_CATEGORY_LABELS, PRODUCT_CATEGORY_OPTIONS } from "@/utils/products";
import { routes } from "@/utils/routes";
import AddedItemSheet from "./added-item-sheet";
import ProductSheet from "./product-sheet";

export type ProductsTab = "list" | "added";

interface ProductsScreenProps {
  tab: ProductsTab;
  products: CatalogProductRow[];
  linkedNames: LinkedName[];
  added: UnmatchedItem[];
  /** How many days `spend` on an added item covers. */
  spendDays: number;
}

type Sheet =
  | { kind: "product"; product?: CatalogProductRow; from?: UnmatchedItem }
  | { kind: "added"; item: UnmatchedItem };

/** The common list every shop picks from, and what shops typed that is not in it. */
export default function ProductsScreen({ tab, products, linkedNames, added, spendDays }: ProductsScreenProps) {
  // The sheet stays mounted after closing so it can slide out; `key` starts the next one fresh.
  const [sheet, setSheet] = useState<{ open: boolean; key: number; content: Sheet | null }>({ open: false, key: 0, content: null });
  const show = (content: Sheet) => setSheet((s) => ({ open: true, key: s.key + 1, content }));
  const setOpen = (open: boolean) => setSheet((s) => ({ ...s, open }));

  const toCheck = added.filter((i) => !i.skipped);
  const content = sheet.content;
  const editing = content?.kind === "product" ? content.product : undefined;

  return (
    <>
      <PageHeader
        title="Product list"
        subtitle="What every shop can pick from"
        backHref={routes.ui.platform}
        actions={
          <Button size="sm" startIcon={<Plus className="h-4 w-4" />} onClick={() => show({ kind: "product" })}>
            Add
          </Button>
        }
      />
      <PageBody>
        <TabLinks
          aria-label="Product list"
          tabs={[
            { href: routes.ui.platformProducts, label: `Common list (${products.filter((p) => p.isActive).length})`, active: tab === "list" },
            { href: routes.ui.platformProductsAdded, label: `Added by shops (${toCheck.length})`, active: tab === "added" },
          ]}
        />
        {tab === "list" ? (
          <CommonList products={products} onOpen={(product) => show({ kind: "product", product })} />
        ) : (
          <AddedByShops items={added} spendDays={spendDays} onOpen={(item) => show({ kind: "added", item })} />
        )}
      </PageBody>

      {content?.kind === "added" && (
        <AddedItemSheet
          key={sheet.key}
          open={sheet.open}
          onOpenChange={setOpen}
          item={content.item}
          products={products}
          onPromote={() => show({ kind: "product", from: content.item })}
        />
      )}
      {content?.kind === "product" && (
        <ProductSheet
          key={sheet.key}
          open={sheet.open}
          onOpenChange={setOpen}
          // The live row, so undoing a match shows in the open sheet.
          product={editing && (products.find((p) => p.id === editing.id) ?? editing)}
          from={content.from}
          otherNames={editing ? linkedNames.filter((l) => l.productId === editing.id && l.name !== editing.name) : []}
        />
      )}
    </>
  );
}

function CommonList({ products, onOpen }: { products: CatalogProductRow[]; onOpen: (product: CatalogProductRow) => void }) {
  const [query, setQuery] = useState("");
  const [shelf, setShelf] = useState<ProductCategory | "all" | "hidden">("all");
  const visible = useMemo(() => {
    const q = query.trim().toUpperCase();
    return products.filter(
      (p) =>
        (shelf === "hidden" ? !p.isActive : p.isActive && (shelf === "all" || p.category === shelf)) &&
        (q === "" || `${p.name} ${p.brand ?? ""}`.includes(q))
    );
  }, [products, query, shelf]);
  const hidden = products.filter((p) => !p.isActive).length;

  return (
    <>
      <Input
        type="search"
        placeholder="Search products"
        containerClassName="lg:max-w-md"
        startIcon={<Search className="h-5 w-5" />}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <Chips<ProductCategory | "all" | "hidden">
        aria-label="Shelf"
        value={shelf}
        onChange={setShelf}
        options={[
          { value: "all", label: "All" },
          ...PRODUCT_CATEGORY_OPTIONS.filter((c) => products.some((p) => p.isActive && p.category === c.value)),
          ...(hidden > 0 ? [{ value: "hidden" as const, label: "Hidden", count: hidden }] : []),
        ]}
      />
      {visible.length === 0 ? (
        <EmptyState
          icon={PackageSearch}
          title={products.length === 0 ? "The list is empty" : "Nothing matches"}
          description={products.length === 0 ? "Add the products shops buy. Every shop can then tick them instead of typing." : "Try another search or shelf."}
        />
      ) : (
        <Card className="divide-y divide-border p-0">
          {visible.map((p) => (
            <ListRow key={p.id} dense onClick={() => onOpen(p)} trailing="pencil">
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate font-medium", !p.isActive && "text-muted")}>{p.name}</span>
                <span className="block truncate text-label text-muted">
                  {[PRODUCT_CATEGORY_LABELS[p.category], p.brand && !p.name.includes(p.brand) ? p.brand : null, describePack(p) ?? `by the ${p.displayUnit}`]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              {p.shops > 0 && (
                <span className="shrink-0 text-label tabular-nums text-muted">
                  {p.shops} shop{p.shops === 1 ? "" : "s"}
                </span>
              )}
            </ListRow>
          ))}
        </Card>
      )}
    </>
  );
}

function AddedByShops({ items, spendDays, onOpen }: { items: UnmatchedItem[]; spendDays: number; onOpen: (item: UnmatchedItem) => void }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"new" | "skipped">("new");
  const q = query.trim().toUpperCase();
  const skipped = items.filter((i) => i.skipped).length;
  const visible = items.filter((i) => i.skipped === (filter === "skipped") && (q === "" || i.name.includes(q)));

  return (
    <>
      <Input
        type="search"
        placeholder="Search items"
        containerClassName="lg:max-w-md"
        startIcon={<Search className="h-5 w-5" />}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {(skipped > 0 || filter === "skipped") && (
        <Chips<"new" | "skipped">
          aria-label="Filter"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "new", label: "To check", count: items.length - skipped },
            { value: "skipped", label: "Skipped", count: skipped },
          ]}
        />
      )}
      {visible.length === 0 ? (
        <EmptyState
          icon={PackageCheck}
          title={q !== "" ? "Nothing matches" : filter === "skipped" ? "Nothing skipped" : "All checked"}
          description={q !== "" ? "Try another search." : "Items a shop types that are not in the common list appear here."}
        />
      ) : (
        <>
          <p className="px-1 text-label text-muted">Spend is for the last {spendDays} days.</p>
          <Card className="divide-y divide-border p-0">
            {visible.map((i) => (
              <ListRow key={`${i.baseUnit}|${i.name}`} dense onClick={() => onOpen(i)} trailing="chevron">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{i.name}</span>
                  <span className="block truncate text-label text-muted">
                    {[i.shops === 1 ? i.shopNames[0] : `${i.shops} shops`, describePack(i) ?? `by the ${i.displayUnit}`].join(" · ")}
                  </span>
                </span>
                {i.spend > 0 ? <span className="shrink-0 font-semibold tabular-nums">{formatMoney(i.spend)}</span> : <Badge>Not bought</Badge>}
              </ListRow>
            ))}
          </Card>
        </>
      )}
    </>
  );
}
