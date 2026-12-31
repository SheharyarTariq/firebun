import type { Metadata } from "next";
import PosScreen from "@/components/pos";
import SetupChecklist from "@/components/setup-checklist";
import { requireShopUser } from "@/server/auth/dal";
import { getPosCatalog } from "@/server/orders/queries";
import { getSettings, getTodayBusinessDate } from "@/server/settings/queries";
import { getSetupProgress } from "@/server/setup/queries";
import { formatBusinessDate } from "@/utils/helper";

export const metadata: Metadata = { title: "Counter" };

export default async function PosPage() {
  const user = await requireShopUser();
  const [catalog, settings, businessDate] = await Promise.all([
    getPosCatalog(user.shopId),
    getSettings(user.shopId),
    getTodayBusinessDate(user.shopId),
  ]);

  return (
    <PosScreen
      catalog={catalog}
      settings={{
        defaultDeliveryCharge: settings.defaultDeliveryCharge,
        staffMaxDiscountPct: settings.staffMaxDiscountPct,
        autoPrintOnPlace: settings.autoPrintOnPlace,
        printKitchenCopy: settings.printKitchenCopy,
      }}
      user={{ name: user.name, role: user.role, shopId: user.shopId }}
      businessDateLabel={formatBusinessDate(businessDate)}
      // Only a shop with nothing to sell pays for these counts.
      setup={catalog.length === 0 && user.role === "admin" ? <SetupChecklist progress={await getSetupProgress(user.shopId)} /> : undefined}
    />
  );
}
