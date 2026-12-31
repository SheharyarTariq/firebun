import { Suspense } from "react";
import ExpensesShell from "@/components/expenses";
import { EXPENSE_CATEGORY_SUGGESTIONS } from "@/db/schema";
import { requireShopUser } from "@/server/auth/dal";
import { listExpenseCategories } from "@/server/expenses/queries";
import { getSettings, getTodayBusinessDate } from "@/server/settings/queries";
import { capsName } from "@/utils/helper";

/** Header, Add button and period picker persist here; the list underneath swaps per period. */
export default async function ExpensesLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await requireShopUser();
  const [settings, today, usedCategories] = await Promise.all([
    getSettings(user.shopId),
    getTodayBusinessDate(user.shopId),
    listExpenseCategories(user.shopId),
  ]);
  const categories = [...new Set([...EXPENSE_CATEGORY_SUGGESTIONS, ...usedCategories].map(capsName))];

  return (
    <Suspense>
      <ExpensesShell today={today} categories={categories} canAdd={user.role === "admin" || settings.staffCanAddExpenses}>
        {children}
      </ExpensesShell>
    </Suspense>
  );
}
