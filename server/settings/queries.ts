import "server-only";
import { cache } from "react";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { settings, type Settings } from "@/db/schema";
import type { ShopId } from "@/server/auth/shop";
import { businessDateFor } from "@/utils/helper";

/** The shop's settings row, memoised per request. Every shop gets one when it is created. */
export const getSettings = cache(async (shopId: ShopId): Promise<Settings> => {
  const row = await getDb().query.settings.findFirst({ where: eq(settings.shopId, shopId) });
  if (!row) throw new Error(`Settings row is missing for shop ${shopId}.`);
  return row;
});

/** Today's business date in shop time, honouring the shop's day cutoff. */
export async function getTodayBusinessDate(shopId: ShopId): Promise<string> {
  const s = await getSettings(shopId);
  return businessDateFor(new Date(), s.businessDayCutoffHour);
}
