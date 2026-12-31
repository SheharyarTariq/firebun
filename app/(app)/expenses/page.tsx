import type { Metadata } from "next";
import ExpensesList from "@/components/expenses/list";
import { EXPENSE_CATEGORY_SUGGESTIONS } from "@/db/schema";
import { requireShopUser } from "@/server/auth/dal";
import { listExpenseCategories, listExpenses, sumExpenses } from "@/server/expenses/queries";
import { getSettings, getTodayBusinessDate } from "@/server/settings/queries";
import { capsName, EXPENSE_PRESETS, resolvePeriod } from "@/utils/helper";

export const metadata: Metadata = { title: "Expenses" };

interface PageProps {
  searchParams: Promise<{ period?: string; from?: string; to?: string }>;
}

export default async function ExpensesPage({ searchParams }: PageProps) {
  const user = await requireShopUser();
  const [query, settings, today] = await Promise.all([
    searchParams,
    getSettings(user.shopId),
    getTodayBusinessDate(user.shopId),
  ]);
  const { range } = resolvePeriod(query, today, EXPENSE_PRESETS, "thisMonth");

  // Staff only see what they recorded themselves; admins see everything and may edit.
  const onlyOwn = user.role !== "admin";
  const [rows, total, usedCategories] = await Promise.all([
    listExpenses(user.shopId, { ...range, createdBy: onlyOwn ? user.id : undefined }),
    sumExpenses(user.shopId, range, onlyOwn ? user.id : undefined),
    listExpenseCategories(user.shopId),
  ]);

  return (
    <ExpensesList
      rows={rows}
      total={total}
      categories={[...new Set([...EXPENSE_CATEGORY_SUGGESTIONS, ...usedCategories].map(capsName))]}
      today={today}
      canAdd={user.role === "admin" || settings.staffCanAddExpenses}
      canEdit={user.role === "admin"}
    />
  );
}
