import type { BadgeVariant } from "@/components/common/Badge";
import type { OrderStatus, OrderType, PaymentMethod } from "@/db/schema/orders";
import { capsName, isDefaultSize } from "@/utils/helper";

export const ORDER_TYPE_LABELS: Record<OrderType, string> = {
  takeaway: "Takeaway",
  dine_in: "Dine-in",
  delivery: "Delivery",
};

export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: "Unpaid",
  completed: "Paid",
  cancelled: "Cancelled",
};

export const STATUS_BADGE: Record<OrderStatus, BadgeVariant> = {
  pending: "warning",
  completed: "success",
  cancelled: "danger",
};

export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  online: "Online",
};

/**
 * An order line as the screens show it, in capitals like the menu. Lines sold before names went
 * to capitals keep "Fire Bun Fillet Burger" in their snapshot — that is the record, and the bill
 * reprints it as printed — but a list mixing both spellings read as two different items.
 */
export function lineLabel(name: string, variantName: string): string {
  return isDefaultSize(variantName) ? capsName(name) : `${capsName(name)} · ${capsName(variantName)}`;
}
