"use server";

import { revalidatePath } from "next/cache";
import { settingsSchema, type SettingsFormInput } from "@/components/settings/schema";
import { requireShopAdmin } from "@/server/auth/dal";
import { validatedAction } from "@/server/run-action";
import { updateSettings } from "@/server/settings/service";
import type { ActionResult } from "@/utils/action-result";

export async function updateSettingsAction(input: SettingsFormInput): Promise<ActionResult<void>> {
  const user = await requireShopAdmin();
  return validatedAction(settingsSchema, input, async () => {
    await updateSettings(user.shopId, input, user.id);
    // Delivery default, staff caps and receipt text are read by the counter and every page.
    revalidatePath("/", "layout");
  });
}
