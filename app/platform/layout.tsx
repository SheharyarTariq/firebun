import { requireSuperAdmin } from "@/server/auth/dal";

/**
 * The super admin's area: every shop on the platform, never inside one. No tab bar — the
 * shop screens' tabs are each shop's own. Pages and actions call requireSuperAdmin() too,
 * because layouts and pages render in parallel.
 */
export default async function PlatformLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await requireSuperAdmin();
  return (
    <div className="flex min-h-dvh flex-col">
      <main className="flex flex-1 flex-col pb-[calc(1.5rem+env(safe-area-inset-bottom))]">{children}</main>
    </div>
  );
}
