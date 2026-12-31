import { sql } from "drizzle-orm";
import { check, date, index, integer, pgTable, text } from "drizzle-orm/pg-core";
import { createdAt, id, money, timestampTz } from "./_columns";
import { shopRef } from "./shops";
import { users } from "./users";

/** Suggested categories; the column is free text so the owner can add more. */
/** In capitals, like every saved category (`capsName`), so a suggestion and a used one merge. */
export const EXPENSE_CATEGORY_SUGGESTIONS = [
  "RENT",
  "ELECTRICITY",
  "GAS",
  "SALARY",
  "RIDER",
  "MAINTENANCE",
  "PACKAGING",
  "OTHER",
] as const;

export const expenses = pgTable(
  "expenses",
  {
    id: id(),
    shopId: shopRef(),
    category: text().notNull(),
    amount: money().notNull(),
    description: text().notNull(),
    /** Shop-local calendar date, for period reports. */
    expenseDate: date({ mode: "string" }).notNull(),
    createdBy: integer()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    updatedBy: integer().references(() => users.id),
    updatedAt: timestampTz(),
  },
  (t) => [
    index("expenses_date_idx").on(t.shopId, t.expenseDate),
    index("expenses_created_by_idx").on(t.createdBy, t.expenseDate),
    check("expenses_amount_check", sql`${t.amount} > 0`),
  ]
).enableRLS();

export type Expense = typeof expenses.$inferSelect;
export type NewExpense = typeof expenses.$inferInsert;
