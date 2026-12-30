import type { Metadata } from "next";
import MenuScreen from "@/components/menu";
import { requireShopAdmin } from "@/server/auth/dal";
import { listMenu } from "@/server/menu/queries";

export const metadata: Metadata = { title: "Menu" };

export default async function MenuPage() {
  const { shopId } = await requireShopAdmin();
  const categories = await listMenu(shopId);
  return <MenuScreen categories={categories} />;
}
