import type { Metadata } from "next";
import { signOutAction } from "@/app/actions";
import ChangePasswordSheet from "@/components/more/change-password-sheet";
import SignOutButton from "@/components/more/sign-out-button";
import PlatformOverview from "@/components/platform";
import { requireSuperAdmin } from "@/server/auth/dal";
import { countUnmatchedItems } from "@/server/catalog/queries";
import { getPlatformToday, listShopsOverview, listWaitingShops } from "@/server/platform/queries";
import { FINANCE_PRESETS, resolvePeriod } from "@/utils/helper";

export const metadata: Metadata = { title: "Shops" };

interface PageProps {
  searchParams: Promise<{ period?: string; from?: string; to?: string }>;
}

export default async function PlatformPage({ searchParams }: PageProps) {
  const [me, query] = await Promise.all([requireSuperAdmin(), searchParams]);
  const today = getPlatformToday();
  const { preset, range } = resolvePeriod(query, today, FINANCE_PRESETS, "thisMonth");
  const [shops, waiting, unmatched] = await Promise.all([listShopsOverview(range), listWaitingShops(), countUnmatchedItems()]);

  return (
    <PlatformOverview
      shops={shops}
      waiting={waiting}
      unmatched={unmatched}
      preset={preset}
      range={range}
      today={today}
      me={{ name: me.name, email: me.email }}
      account={
        <>
          <ChangePasswordSheet />
          <SignOutButton action={signOutAction} />
        </>
      }
    />
  );
}
