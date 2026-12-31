import type { Metadata } from "next";
import ToBuyScreen from "@/components/inventory/to-buy";
import { requireShopAdmin } from "@/server/auth/dal";
import { getToBuyList } from "@/server/inventory/to-buy";
import { getSettings, getTodayBusinessDate } from "@/server/settings/queries";

export const metadata: Metadata = { title: "What to buy" };

const DAYS = ["1", "3", "7"];

interface PageProps {
  searchParams: Promise<{ days?: string }>;
}

export default async function ToBuyPage({ searchParams }: PageProps) {
  const [{ shopId }, query] = await Promise.all([requireShopAdmin(), searchParams]);
  const days = DAYS.includes(query.days ?? "") ? (query.days as string) : "1";
  const [settings, today] = await Promise.all([getSettings(shopId), getTodayBusinessDate(shopId)]);
  const list = await getToBuyList(shopId, today, Number(days));
  // Remounted per span: amounts changed by hand belong to the list they were changed on.
  return <ToBuyScreen key={days} shopId={shopId} shopName={settings.shopName} list={list} days={days} />;
}
