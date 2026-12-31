import type { Metadata } from "next";
import ProductsScreen from "@/components/platform/products";
import { requireSuperAdmin } from "@/server/auth/dal";
import { listCatalogProducts, listLinkedNames, listUnmatchedItems } from "@/server/catalog/queries";
import { getPlatformToday } from "@/server/platform/queries";
import { shiftIsoDate } from "@/utils/helper";

export const metadata: Metadata = { title: "Product list" };

const SPEND_DAYS = 90;

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [, { tab }] = await Promise.all([requireSuperAdmin(), searchParams]);
  const [products, linkedNames, added] = await Promise.all([
    listCatalogProducts(),
    listLinkedNames(),
    listUnmatchedItems(shiftIsoDate(getPlatformToday(), 1 - SPEND_DAYS)),
  ]);
  return <ProductsScreen tab={tab === "added" ? "added" : "list"} products={products} linkedNames={linkedNames} added={added} spendDays={SPEND_DAYS} />;
}
