import type { BillItem } from "@/server/inventory/bills";
import { entryUnitOptions, parseNumberInput, roundMoney, type EntryUnit } from "@/utils/helper";
import type { DraftLine } from "./draft-store";

/** A typed number, or null while the field is empty or not a number yet. */
export function typedNumber(raw: string): number | null {
  if (raw.trim() === "") return null;
  const value = parseNumberInput(raw);
  return Number.isFinite(value) ? value : null;
}

/** The unit in force: what was picked, else last time's, else the item's first. */
export function lineUnit(line: DraftLine, item: BillItem): EntryUnit {
  const allowed = entryUnitOptions(item).map((o) => o.value);
  // The item may have lost its pack since the draft, or since the last purchase.
  const wanted = [line.unit, item.last?.enteredUnit].find((u) => u && allowed.includes(u as EntryUnit));
  return (wanted as EntryUnit | undefined) ?? allowed[0];
}

/** Rupees for the whole line; null until there is enough typed to know. */
export function lineTotal(line: DraftLine): number | null {
  const price = typedNumber(line.price);
  if (price === null) return null;
  if (line.priceMode === "total") return roundMoney(price);
  const qty = typedNumber(line.qty);
  return qty === null ? null : roundMoney(qty * price);
}
