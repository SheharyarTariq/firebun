import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { getDb, type DbOrTx } from "@/db";
import { customers, type Customer } from "@/db/schema";
import type { ShopId } from "@/server/auth/shop";
import { ServiceError } from "@/server/errors";
import { isPhoneLike, normalisePhone, titleCaseName } from "@/utils/helper";
import { countUnpaidOrdersFor } from "./queries";

export interface CustomerInput {
  /** Optional: the phone is the identity, so a customer may be known only by their number. */
  name?: string | null;
  phone: string;
  note?: string | null;
}

function normalise(input: CustomerInput) {
  const phone = normalisePhone(input.phone);
  if (!isPhoneLike(phone)) {
    throw new ServiceError("That does not look like a phone number.", { phone: "Check the number" });
  }
  const name = input.name?.trim() ? titleCaseName(input.name) : null;
  return { name, phone, note: input.note?.trim() || null };
}

/**
 * The phone is the identity, so a clash is reported by naming who already has it — the
 * cashier can then pick that customer instead of inventing a second row for one person.
 */
async function assertPhoneFree(tx: DbOrTx, shopId: ShopId, phone: string, exceptId?: number) {
  const [clash] = await tx
    .select({ id: customers.id, name: customers.name })
    .from(customers)
    .where(
      and(
        eq(customers.shopId, shopId),
        eq(customers.phone, phone),
        exceptId ? ne(customers.id, exceptId) : undefined
      )
    );
  if (clash) {
    throw new ServiceError(`${clash.name ?? "Another customer"} already has that number.`, { phone: "Already used" });
  }
}

export async function createCustomer(shopId: ShopId, input: CustomerInput): Promise<Customer> {
  const values = normalise(input);
  return getDb().transaction(async (tx) => {
    await assertPhoneFree(tx, shopId, values.phone);
    const [row] = await tx.insert(customers).values({ ...values, shopId }).returning();
    return row;
  });
}

export async function updateCustomer(
  shopId: ShopId,
  id: number,
  input: CustomerInput
): Promise<Customer> {
  const values = normalise(input);
  return getDb().transaction(async (tx) => {
    await assertPhoneFree(tx, shopId, values.phone, id);
    const [row] = await tx
      .update(customers)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(customers.id, id), eq(customers.shopId, shopId)))
      .returning();
    if (!row) throw new ServiceError("Customer not found.");
    return row;
  });
}

/**
 * Past orders keep their own name and phone, so deleting loses no history — but it would hide
 * a debt, so it waits until the customer is square.
 */
export async function deleteCustomer(shopId: ShopId, id: number): Promise<void> {
  const [customer] = await getDb()
    .select()
    .from(customers)
    .where(and(eq(customers.id, id), eq(customers.shopId, shopId)));
  if (!customer) throw new ServiceError("Customer not found.");

  const unpaid = await countUnpaidOrdersFor(shopId, id);
  if (unpaid.orders > 0) {
    throw new ServiceError(
      `${customer.name} still owes Rs ${unpaid.amount.toLocaleString("en-PK")} on ${unpaid.orders} order${unpaid.orders === 1 ? "" : "s"}. Settle those first.`
    );
  }
  await getDb()
    .delete(customers)
    .where(and(eq(customers.id, id), eq(customers.shopId, shopId)));
}

/**
 * Used while placing an order: find the customer by phone or make one. Keeps the counter to a
 * single step when a regular turns up whose number is already on file.
 */
export async function findOrCreateCustomer(
  tx: DbOrTx,
  shopId: ShopId,
  input: CustomerInput
): Promise<Customer> {
  const values = normalise(input);
  const [existing] = await tx
    .select()
    .from(customers)
    .where(and(eq(customers.shopId, shopId), eq(customers.phone, values.phone)));
  if (existing) return existing;
  const [row] = await tx.insert(customers).values({ ...values, shopId }).returning();
  return row;
}
