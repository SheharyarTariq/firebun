import Banner from "@/components/common/Banner";
import type { LastPurchase } from "@/server/inventory/bills";
import { priceJump } from "@/utils/buying";
import { formatBusinessDate, formatCostPerUnit, type DisplayUnit } from "@/utils/helper";

interface PriceCheckProps {
  /** Rupees per base unit as typed; null while the form is incomplete. */
  unitCost: number | null;
  last: LastPurchase | null;
  displayUnit: DisplayUnit;
}

/** "Last time Rs 400 / kg. Is this right?" — a question, never a block: prices do jump. */
export default function PriceCheck({ unitCost, last, displayUnit }: PriceCheckProps) {
  const jump = priceJump(unitCost, last?.unitCost);
  if (!jump || !last || unitCost === null) return null;
  return (
    <Banner tone="warning" compact role="status">
      Now {formatCostPerUnit(unitCost, displayUnit)}. Last time {formatCostPerUnit(last.unitCost, displayUnit)} (
      {formatBusinessDate(last.purchaseDate, "d MMM")}). Is this right?
    </Banner>
  );
}
