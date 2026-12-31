import { redirect } from "next/navigation";
import { verifySession } from "@/server/auth/dal";
import { routes } from "@/utils/routes";

// The root route has no content of its own (the proxy normally redirects before this runs):
// the counter for a shop's people, the platform for the super admin.
export default async function Home() {
  const session = await verifySession();
  redirect(routes.ui.homeFor(session.role));
}
