import type { Metadata } from "next";
import PrinterScreen from "@/components/printing";
import { requireShopUser } from "@/server/auth/dal";
import { getSettings } from "@/server/settings/queries";

export const metadata: Metadata = { title: "Printer" };

export default async function PrinterPage() {
  const { shopId } = await requireShopUser();
  const settings = await getSettings(shopId);
  return (
    <PrinterScreen
      printKitchenCopy={settings.printKitchenCopy}
      autoPrintOnPlace={settings.autoPrintOnPlace}
    />
  );
}
