import { asShopUser, loadSessionUser } from "@/server/auth/dal";
import { buildFinanceCsv, FINANCE_DATASETS, type FinanceDataset } from "@/server/finance/exports";
import { getSettings } from "@/server/settings/queries";
import { isIsoDate, slugify } from "@/utils/helper";

/**
 * GET /api/finance/export?type=orders|purchases|expenses&from=yyyy-mm-dd&to=yyyy-mm-dd — a
 * shop admin's own rows only. The user is re-checked against the database (deactivated,
 * signed out elsewhere, shop suspended), not just the cookie; the proxy skips /api.
 */
export async function GET(request: Request) {
  const signedIn = await loadSessionUser();
  if (!signedIn) return new Response("Unauthorized", { status: 401 });
  const user = asShopUser(signedIn);
  if (!user || user.role !== "admin") return new Response("Forbidden", { status: 403 });

  const url = new URL(request.url);
  const type = url.searchParams.get("type");
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if (!FINANCE_DATASETS.includes(type as FinanceDataset) || !isIsoDate(from) || !isIsoDate(to)) {
    return new Response("Bad request", { status: 400 });
  }

  const [csv, settings] = await Promise.all([
    buildFinanceCsv(user.shopId, type as FinanceDataset, { from, to }),
    getSettings(user.shopId),
  ]);
  const prefix = slugify(settings.shopName) || "shop";
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${prefix}-${type}-${from}-to-${to}.csv"`,
      "cache-control": "no-store",
    },
  });
}
