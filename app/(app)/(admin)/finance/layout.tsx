import { Suspense } from "react";
import FinanceShell from "@/components/finance";
import { requireShopAdmin } from "@/server/auth/dal";
import { getTodayBusinessDate } from "@/server/settings/queries";

/** Header + period picker persist here; the page underneath swaps per period. */
export default async function FinanceLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const { shopId } = await requireShopAdmin();
  const today = await getTodayBusinessDate(shopId);
  return (
    <Suspense>
      <FinanceShell today={today}>{children}</FinanceShell>
    </Suspense>
  );
}
