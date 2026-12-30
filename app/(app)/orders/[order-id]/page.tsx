import type { Metadata } from "next";
import { notFound } from "next/navigation";
import OrderDetails from "@/components/orders/order-details";
import { requireShopUser } from "@/server/auth/dal";
import { getOrderDetails, getPosCatalog } from "@/server/orders/queries";
import { cancelDenialReason, changeOrCancelDenialReason, editDenialReason } from "@/server/orders/service";
import { getSettings } from "@/server/settings/queries";
import { formatOrderNumber } from "@/utils/helper";

interface PageProps {
  params: Promise<{ "order-id": string }>;
}

function parseId(raw: string): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const id = parseId((await params)["order-id"]);
  if (!id) return { title: "Order" };
  const { shopId } = await requireShopUser();
  const order = await getOrderDetails(shopId, id);
  return { title: order ? `Order ${formatOrderNumber(order.dailySeq)}` : "Order" };
}

export default async function OrderPage({ params }: PageProps) {
  const id = parseId((await params)["order-id"]);
  if (!id) notFound();

  const user = await requireShopUser();
  const [order, settings] = await Promise.all([getOrderDetails(user.shopId, id), getSettings(user.shopId)]);
  if (!order) notFound();

  const cancelDenied = cancelDenialReason(order, user, settings.staffCancelWindowMinutes);
  const editDenied = editDenialReason(order, user, settings.staffCancelWindowMinutes);
  // Blocked from both by the same rule: say it once, not twice.
  const bothDenied = changeOrCancelDenialReason(order, user, settings.staffCancelWindowMinutes);
  // Only loaded when the order can actually be changed — the edit sheet picks from it.
  const catalog = editDenied === null ? await getPosCatalog(user.shopId) : [];

  return (
    <OrderDetails
      order={order}
      viewer={{ id: user.id, role: user.role }}
      canCancel={cancelDenied === null}
      cancelBlockedReason={bothDenied ? null : cancelDenied}
      canEdit={editDenied === null}
      editBlockedReason={bothDenied ?? editDenied}
      catalog={catalog}
      printKitchenCopy={settings.printKitchenCopy}
    />
  );
}
