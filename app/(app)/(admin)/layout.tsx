import { requireShopAdmin } from "@/server/auth/dal";

/**
 * Admin-only route group (/inventory, /menu, /finance, /users, /settings).
 * Layouts and pages render in parallel, so every page and Server Action under these routes
 * calls requireShopAdmin() itself as well — it also hands them the shop id their queries take.
 */
export default async function AdminLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  await requireShopAdmin();
  return <>{children}</>;
}
