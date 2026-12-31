import type { Metadata } from "next";
import SettingsScreen from "@/components/settings";
import { requireShopAdmin } from "@/server/auth/dal";
import { getSettings } from "@/server/settings/queries";

export const metadata: Metadata = { title: "Shop settings" };

export default async function SettingsPage() {
  const { shopId } = await requireShopAdmin();
  const settings = await getSettings(shopId);
  return <SettingsScreen settings={settings} />;
}
