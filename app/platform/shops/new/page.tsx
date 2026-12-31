import type { Metadata } from "next";
import PageHeader from "@/components/layout/page-header";
import PageBody from "@/components/layout/page-body";
import ShopForm from "@/components/platform/shop-form";
import { requireSuperAdmin } from "@/server/auth/dal";
import { routes } from "@/utils/routes";

export const metadata: Metadata = { title: "New shop" };

export default async function NewShopPage() {
  await requireSuperAdmin();
  return (
    <>
      <PageHeader title="New shop" subtitle="The shop and its first admin" backHref={routes.ui.platform} />
      <PageBody gap={4}>
        <ShopForm />
      </PageBody>
    </>
  );
}
