"use client";

import { useMemo, useState, useTransition } from "react";
import { ChefHat, ImagePlus, Scale, Plus, Search, Settings2, UtensilsCrossed } from "lucide-react";
import toast from "react-hot-toast";
import { addSuggestedImagesAction } from "@/app/(app)/(admin)/menu/actions";
import Badge from "@/components/common/Badge";
import Banner from "@/components/common/Banner";
import Button from "@/components/common/Button";
import Card from "@/components/common/Card";
import Chips, { type ChipOption } from "@/components/common/Chips";
import ConfirmSheet from "@/components/common/ConfirmSheet";
import EmptyState from "@/components/common/EmptyState";
import Input from "@/components/common/Input";
import ItemPicture from "@/components/common/ItemPicture";
import ListRow from "@/components/common/ListRow";
import SectionHeading from "@/components/common/SectionHeading";
import PageHeader from "@/components/layout/page-header";
import PageBody from "@/components/layout/page-body";
import type { MenuCategoryWithItems, MenuListItem } from "@/server/menu/queries";
import { unusualServing } from "@/utils/buying";
import { callAction } from "@/utils/call-action";
import { cn } from "@/utils/cn";
import { suggestFoodImage } from "@/utils/food-images";
import { formatQty } from "@/utils/helper";
import { routes } from "@/utils/routes";
import CategoryManagerSheet from "./category-manager-sheet";
import { summariseVariants } from "./format";
import ItemFormSheet from "./item-form-sheet";

interface MenuScreenProps {
  categories: MenuCategoryWithItems[];
}

const ALL = "all";
const NO_RECIPE = "no-recipe";
const ODD_AMOUNT = "odd-amount";

/** Single items whose active sizes all lack a recipe (deals are composed of other items). */
const needsRecipe = (item: MenuListItem) =>
  item.kind === "single" && item.isActive && !item.variants.some((v) => v.isActive && v.recipes.length > 0);

/** Recipe lines taking an unlikely amount for one serving: "60 kg MACK FRIES". */
const oddAmounts = (item: MenuListItem): string[] =>
  item.isActive
    ? item.variants
        .filter((v) => v.isActive)
        .flatMap((v) => v.recipes)
        .filter((r) => unusualServing(r.inventoryItem, r.quantity))
        .map((r) => `${formatQty(r.quantity, r.inventoryItem.baseUnit)} ${r.inventoryItem.name}`)
    : [];

export default function MenuScreen({ categories }: MenuScreenProps) {
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>(ALL);
  const [createOpen, setCreateOpen] = useState(false);
  const [createKey, setCreateKey] = useState(0);
  const [manageOpen, setManageOpen] = useState(false);
  const [picturesOpen, setPicturesOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  const openCreate = () => {
    setCreateKey((k) => k + 1);
    setCreateOpen(true);
  };

  const allItems = categories.flatMap((c) => c.items);
  const totalItems = allItems.filter((i) => i.isActive).length;
  const soldOut = allItems.filter((i) => i.isActive && !i.isAvailable).length;
  const singles = allItems.filter((i) => i.kind === "single" && i.isActive);
  const missingRecipe = singles.filter(needsRecipe).length;
  const odd = allItems.filter((i) => oddAmounts(i).length > 0);
  const withRecipe = singles.length - missingRecipe;

  /** Items with no picture whose name says which one they want (the service applies the same rule). */
  const pictureless = categories.flatMap((c) =>
    c.items
      .filter((i) => i.isActive && !i.imageUrl)
      .map((i) => ({ id: i.id, name: i.name, src: suggestFoodImage({ ...i, categoryName: c.name }) }))
      .filter((i) => i.src !== null)
  );
  const picturelessCount = `${pictureless.length} item${pictureless.length === 1 ? "" : "s"}`;

  const handleAddPictures = () => {
    startTransition(async () => {
      const result = await callAction(addSuggestedImagesAction());
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`Pictures added to ${result.data.count} item${result.data.count === 1 ? "" : "s"}`);
      setPicturesOpen(false);
    });
  };

  const chipOptions: ChipOption[] = [
    { value: ALL, label: "All", count: totalItems },
    ...(missingRecipe > 0 ? [{ value: NO_RECIPE, label: "No recipe", count: missingRecipe }] : []),
    ...(odd.length > 0 ? [{ value: ODD_AMOUNT, label: "Check amounts", count: odd.length }] : []),
    ...categories
      .filter((c) => c.isActive || c.items.length > 0)
      .map((c) => ({ value: String(c.id), label: c.name, count: c.items.length })),
  ];

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return categories
      .filter((c) => categoryFilter === ALL || categoryFilter === NO_RECIPE || categoryFilter === ODD_AMOUNT || String(c.id) === categoryFilter)
      .map((c) => ({
        ...c,
        items: c.items
          .filter((i) => categoryFilter !== NO_RECIPE || needsRecipe(i))
          .filter((i) => categoryFilter !== ODD_AMOUNT || oddAmounts(i).length > 0)
          .filter((i) => q === "" || i.name.toLowerCase().includes(q)),
      }))
      .filter((c) => c.items.length > 0);
  }, [categories, categoryFilter, query]);

  return (
    <>
      <PageHeader
        title="Menu"
        // Sold-out is the urgent fact, so it leads. The old line put it last in a single
        // truncating row and it was the first thing cut off.
        subtitle={[
          soldOut > 0 ? `${soldOut} sold out` : null,
          singles.length - withRecipe > 0 ? `${singles.length - withRecipe} without a recipe` : null,
          `${totalItems} items`,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            <Button
              size="icon"
              variant="header"
              aria-label="Manage categories"
              onClick={() => setManageOpen(true)}
            >
              <Settings2 className="h-5 w-5" />
            </Button>
            <Button size="sm" startIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
              Add
            </Button>
          </>
        }
      />

      <PageBody gap={3}>
        <Input
          type="search"
          placeholder="Search menu"
          containerClassName="lg:max-w-md"
          startIcon={<Search className="h-5 w-5" />}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {/*
          * The chips row gets the full width back. It sat in a flex row beside the categories
          * button while keeping its own `-mx-4` bleed, so scrolling chips ran underneath that
          * button; managing categories is an admin action and belongs in the header anyway.
          */}
        <Chips
          aria-label="Category"
          value={categoryFilter}
          onChange={setCategoryFilter}
          options={chipOptions}
        />

        {odd.length > 0 && categoryFilter !== ODD_AMOUNT && query === "" && (
          <Banner
            tone="brand"
            icon={<Scale className="h-5 w-5" />}
            title={`Check the amounts in ${odd.length} recipe${odd.length === 1 ? "" : "s"}`}
            onClick={() => setCategoryFilter(ODD_AMOUNT)}
          >
            {odd[0].name} takes {oddAmounts(odd[0])[0]} for one serving. Every sale deducts that much.
          </Banner>
        )}

        {missingRecipe > 0 && categoryFilter !== NO_RECIPE && query === "" && (
          <Banner
            tone="brand"
            icon={<ChefHat className="h-5 w-5" />}
            title={missingRecipe === singles.length ? "Recipes are the next step" : `${missingRecipe} item${missingRecipe === 1 ? "" : "s"} still without a recipe`}
            onClick={() => setCategoryFilter(NO_RECIPE)}
          >
            Sales only deduct stock for items with a recipe. Tap to see which ones are missing.
          </Banner>
        )}

        {pictureless.length > 0 && query === "" && (
          <Button
            variant="outline"
            className="w-full lg:max-w-md"
            startIcon={<ImagePlus className="h-4 w-4" />}
            onClick={() => setPicturesOpen(true)}
          >
            Add pictures to {picturelessCount}
          </Button>
        )}

        {visible.length === 0 ? (
          categories.length === 0 ? (
            // Nothing can be added until a category exists, so point straight at that.
            <EmptyState
              icon={Settings2}
              title="Start with a category"
              description="Menu items live inside categories like Burgers, Pizza and Drinks. Add one, then add items to it."
              action={
                <Button startIcon={<Plus className="h-4 w-4" />} onClick={() => setManageOpen(true)}>
                  Add category
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={UtensilsCrossed}
              title={totalItems === 0 ? "No menu items yet" : "Nothing matches"}
              description={
                totalItems === 0
                  ? "Add items with their sizes and prices, then link each size to inventory."
                  : "Try a different search or category."
              }
              action={
                totalItems === 0 ? (
                  <Button startIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                    Add first item
                  </Button>
                ) : undefined
              }
            />
          )
        ) : (
          visible.map((category) => (
            <section key={category.id} className="space-y-2">
              <SectionHeading className="flex items-center gap-2 px-1">
                {category.name}
                {!category.isActive && <Badge>Hidden</Badge>}
              </SectionHeading>
              <Card className="divide-y divide-border p-0">
                {category.items.map((item) => (
                  <MenuRow key={item.id} item={item} />
                ))}
              </Card>
            </section>
          ))
        )}
      </PageBody>

      <ItemFormSheet
        key={createKey}
        open={createOpen}
        onOpenChange={setCreateOpen}
        categories={categories}
      />
      <ConfirmSheet
        open={picturesOpen}
        onOpenChange={setPicturesOpen}
        title={`Add pictures to ${picturelessCount}?`}
        description="Chosen from each item’s name. To change one later, open the item and tap Edit."
        confirmLabel="Add pictures"
        isLoading={isPending}
        onConfirm={handleAddPictures}
      >
        <ul className="grid grid-cols-3 gap-x-2 gap-y-3 sm:grid-cols-4">
          {pictureless.map((i) => (
            <li key={i.id} className="flex flex-col items-center gap-1 text-center">
              <ItemPicture src={i.src} className="h-12 w-12" />
              <span className="line-clamp-2 text-xs">{i.name}</span>
            </li>
          ))}
        </ul>
      </ConfirmSheet>
      <CategoryManagerSheet
        open={manageOpen}
        onOpenChange={setManageOpen}
        categories={categories}
      />
    </>
  );
}

function MenuRow({ item }: { item: MenuListItem }) {
  const isDeal = item.kind === "deal";
  const activeVariants = item.variants.filter((v) => v.isActive);
  const withRecipe = activeVariants.filter((v) => v.recipes.length > 0).length;
  const slots = item.variants.reduce((n, v) => n + v.dealSlots.length, 0);
  const odd = oddAmounts(item);

  return (
    <ListRow href={routes.ui.menuItemDetails(item.id)} trailing="chevron">
      <ItemPicture src={item.imageUrl} className={cn(!item.isActive && "opacity-50")} />
      <div className="min-w-0 flex-1">
        <p className={cn("line-clamp-2 font-medium", !item.isActive && "text-muted line-through")}>
          {item.name}
        </p>
        <p className="truncate text-xs text-muted">{summariseVariants(item.variants)}</p>
        {odd.length > 0 && <p className="line-clamp-2 text-xs text-warning">Check: {odd.join(", ")}</p>}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {!item.isActive ? (
          <Badge>Hidden</Badge>
        ) : !item.isAvailable ? (
          <Badge variant="danger">Sold out</Badge>
        ) : null}
        {isDeal ? (
          <Badge variant={slots > 0 ? "info" : "warning"}>
            {slots > 0 ? `${slots} slot${slots === 1 ? "" : "s"}` : "No slots"}
          </Badge>
        ) : withRecipe === 0 ? (
          <Badge variant="warning">No recipe</Badge>
        ) : withRecipe < activeVariants.length ? (
          <Badge variant="warning">
            Recipe {withRecipe}/{activeVariants.length}
          </Badge>
        ) : (
          <Badge variant="success">Recipe ✓</Badge>
        )}
      </div>
    </ListRow>
  );
}
