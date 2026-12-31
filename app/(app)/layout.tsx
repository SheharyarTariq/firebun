import BottomNav, { type NavBadge } from "@/components/layout/bottom-nav";
import OfflineBanner from "@/components/layout/offline-banner";
import { requireShopUser } from "@/server/auth/dal";
import { countInventoryAttention } from "@/server/inventory/queries";
import { countItemsWithoutRecipe } from "@/server/menu/queries";
import { countPendingOrders } from "@/server/orders/queries";
import { getSettings } from "@/server/settings/queries";
import { routes } from "@/utils/routes";

/** App shell for signed-in users: page content plus the bottom tab bar. */
export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // The user comes first because every count is per shop; after that, one round trip for
  // everything the shell needs (the inventory counts are cheap enough to run for staff too).
  // A super admin has no shop and is sent to the platform from here.
  const user = await requireShopUser();
  const [settings, pendingCount, attention, missingRecipes] = await Promise.all([
    getSettings(user.shopId),
    countPendingOrders(user.shopId),
    countInventoryAttention(user.shopId),
    countItemsWithoutRecipe(user.shopId),
  ]);

  const badges: Partial<Record<string, NavBadge>> = {
    // Unpaid deliveries are normal business, so the badge is brand-coloured, not red.
    [routes.ui.orders]: { count: pendingCount, tone: "brand" },
  };
  if (user.role === "admin") {
    badges[routes.ui.inventory] = {
      count: attention.needed + attention.negative,
      // Red only when a ledger went negative (a count is overdue); low stock is a warning.
      tone: attention.negative > 0 ? "danger" : "warning",
    };
    // Items without a recipe sell without deducting stock — worth a nudge until done.
    badges[routes.ui.menu] = { count: missingRecipes, tone: "warning" };
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <OfflineBanner />
      <main className="flex flex-1 flex-col pb-[calc(var(--spacing-nav)+env(safe-area-inset-bottom))]">
        {children}
      </main>
      <BottomNav role={user.role} showExpenses={user.role === "admin" || settings.staffCanAddExpenses} badges={badges} />
    </div>
  );
}
