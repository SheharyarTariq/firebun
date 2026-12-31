"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, MessageCircle, ReceiptText, ShoppingBasket } from "lucide-react";
import toast from "react-hot-toast";
import Badge from "@/components/common/Badge";
import Button from "@/components/common/Button";
import Card from "@/components/common/Card";
import Checkbox from "@/components/common/Checkbox";
import Chips from "@/components/common/Chips";
import EmptyState from "@/components/common/EmptyState";
import NumberStepper from "@/components/common/NumberStepper";
import SectionHeading from "@/components/common/SectionHeading";
import FloatingBar from "@/components/layout/floating-bar";
import PageBody from "@/components/layout/page-body";
import PageHeader from "@/components/layout/page-header";
import type { ToBuyLine, ToBuyList } from "@/server/inventory/to-buy";
import { cn } from "@/utils/cn";
import { formatBusinessDate, formatMoney, formatQty, fromBaseQty, packLabelOf } from "@/utils/helper";
import { routes } from "@/utils/routes";
import { whatsappLink } from "@/utils/whatsapp";
import { useBillDraft } from "../bill-form/draft-store";

interface ToBuyScreenProps {
  shopId: number;
  shopName: string;
  list: ToBuyList;
  days: string;
}

const DAY_OPTIONS = [
  { value: "1", label: "Tomorrow" },
  { value: "3", label: "3 days" },
  { value: "7", label: "7 days" },
];
const NO_SUPPLIER = "";

/** How the line is counted: in its pack, in pieces, or by the kilo / litre in halves. */
function counting(line: ToBuyLine): { size: number; step: number; label: string } {
  if (line.packSize) return { size: line.packSize, step: 1, label: packLabelOf(line) };
  if (line.baseUnit === "pcs") return { size: 1, step: 1, label: "pcs" };
  return { size: 1000, step: 0.5, label: line.baseUnit === "g" ? "kg" : "L" };
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** "4 packet (10 kg)" / "2.5 kg" */
function amount(line: ToBuyLine, qty: number): string {
  const { size, label } = counting(line);
  const each = line.packSize && line.packSize !== 1 ? ` (${formatQty(qty, line.baseUnit)})` : "";
  return `${round3(qty / size)} ${label}${each}`;
}

function reasonText(line: ToBuyLine): string {
  const { reason } = line;
  switch (reason.kind) {
    case "usage": {
      const left = line.currentQty <= 0 ? "none left" : reason.daysLeft < 1 ? "less than a day left" : `${Math.floor(reason.daysLeft)} day${Math.floor(reason.daysLeft) === 1 ? "" : "s"} left`;
      return `Uses about ${formatQty(Math.round(reason.perDay), line.baseUnit)} a day, ${left}`;
    }
    case "rhythm":
      return `Bought ${reason.everyDays === 1 ? "every day" : `about every ${reason.everyDays} days`}, last ${formatBusinessDate(reason.lastDate, "d MMM")}`;
    case "limit":
      return `At your low-stock limit of ${formatQty(reason.limit, line.baseUnit)}`;
  }
}

/**
 * What to buy for the coming days, by supplier. The shop's own judgement wins: every amount
 * can be changed and every line left out before the list is sent or becomes a stock bill.
 */
export default function ToBuyScreen({ shopId, shopName, list, days }: ToBuyScreenProps) {
  const router = useRouter();
  const [qtyById, setQtyById] = useState<Record<number, number>>({});
  const [left, setLeft] = useState<Set<number>>(new Set());

  const qtyOf = (line: ToBuyLine) => qtyById[line.itemId] ?? line.qty;
  const chosen = list.lines.filter((l) => !left.has(l.itemId));
  const costOf = (line: ToBuyLine) => (line.cost === null ? null : (line.cost / line.qty) * qtyOf(line));
  const estimate = chosen.reduce((n, l) => n + (costOf(l) ?? 0), 0);

  const groups = new Map<string, ToBuyLine[]>();
  for (const line of list.lines) groups.set(line.supplier ?? NO_SUPPLIER, [...(groups.get(line.supplier ?? NO_SUPPLIER) ?? []), line]);
  // Named suppliers first; what has no supplier yet comes last.
  const ordered = [...groups.entries()].sort(([a], [b]) => (a === NO_SUPPLIER ? 1 : b === NO_SUPPLIER ? -1 : a.localeCompare(b)));

  const message = (lines: ToBuyLine[]) => [`${shopName} order:`, ...lines.map((l) => `- ${l.name}: ${amount(l, qtyOf(l))}`)].join("\n");

  const toggle = (id: number) =>
    setLeft((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message(chosen));
      toast.success("List copied");
    } catch {
      toast.error("Could not copy the list on this phone.");
    }
  };

  const handleBill = () => {
    const draft = useBillDraft.getState();
    draft.bindShop(shopId);
    const left = draft.addItems(
      chosen.map((l) => ({
        itemId: l.itemId,
        ...(l.packSize
          ? { unit: "pack" as const, qty: String(round3(qtyOf(l) / l.packSize)) }
          : { unit: l.displayUnit, qty: String(fromBaseQty(qtyOf(l), l.displayUnit)) }),
      }))
    );
    if (left > 0) toast(`${left} item${left === 1 ? " is" : "s are"} already on the bill with a price, so ${left === 1 ? "its amount was" : "their amounts were"} not changed.`);
    const names = new Set(chosen.map((l) => l.supplier));
    const [only] = names;
    if (names.size === 1 && only && useBillDraft.getState().supplier === "") draft.set({ supplier: only });
    router.push(routes.ui.newBill);
  };

  return (
    <>
      <PageHeader
        title="What to buy"
        subtitle={list.lines.length > 0 ? `${chosen.length} item${chosen.length === 1 ? "" : "s"}${estimate > 0 ? ` · about ${formatMoney(estimate)}` : ""}` : undefined}
        backHref={routes.ui.inventory}
      />
      <PageBody gap={4} className="pb-28">
        <Chips
          label="Enough for"
          value={days}
          onChange={(value) => router.replace(`${routes.ui.toBuy}?days=${value}`)}
          options={DAY_OPTIONS}
        />

        {list.lines.length === 0 ? (
          <EmptyState
            icon={ShoppingBasket}
            title={list.unknown.length > 0 ? "Too early to say" : "Nothing to buy"}
            description={
              list.unknown.length > 0
                ? "The list builds itself from your sales and stock bills. It starts once items have recipes or have been bought three times."
                : "Your stock covers these days."
            }
          />
        ) : (
          ordered.map(([supplier, lines]) => {
            const going = lines.filter((l) => !left.has(l.itemId));
            const phone = lines[0].supplierPhone;
            return (
              <section key={supplier} className="space-y-2">
                <div className="flex min-h-9 items-center justify-between gap-3 px-1">
                  <SectionHeading className="min-w-0 truncate">{supplier || (groups.size > 1 ? "No supplier yet" : "To buy")}</SectionHeading>
                  {supplier !== NO_SUPPLIER && phone && going.length > 0 && (
                    <a
                      href={whatsappLink(message(going), phone)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-11 shrink-0 items-center gap-1.5 text-label font-semibold text-success"
                    >
                      <MessageCircle className="h-4 w-4" /> Send to {supplier}
                    </a>
                  )}
                </div>
                <Card className="divide-y divide-border p-0">
                  {lines.map((line) => {
                    const on = !left.has(line.itemId);
                    const qty = qtyOf(line);
                    const { size, step, label } = counting(line);
                    const cost = costOf(line);
                    return (
                      <div key={line.itemId} className="flex items-start gap-2 py-3 pl-1.5 pr-4">
                        <Checkbox checked={on} onChange={() => toggle(line.itemId)} aria-label={`Buy ${line.name}`} />
                        <div className={cn("min-w-0 flex-1 space-y-2", !on && "opacity-50")}>
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="truncate font-medium">{line.name}</p>
                              <p className="text-label text-muted">{reasonText(line)}</p>
                            </div>
                            {cost !== null && <span className="shrink-0 pt-0.5 text-label text-muted tabular-nums">about {formatMoney(cost)}</span>}
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <NumberStepper
                                value={round3(qty / size)}
                                // Unticking is how a line comes off, so the count stops above nothing.
                                min={step === 1 ? 1 : 0.1}
                                step={step}
                                onChange={(n) => setQtyById((prev) => ({ ...prev, [line.itemId]: round3(n) * size }))}
                                disabled={!on}
                                aria-label={`Amount of ${line.name}`}
                              />
                              <span className="truncate text-sm">
                                {label}
                                {line.packSize !== null && line.packSize !== 1 && <span className="text-muted"> ({formatQty(qty, line.baseUnit)})</span>}
                              </span>
                            </div>
                            {line.currentQty < 0 && <Badge variant="danger">Count it first</Badge>}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </Card>
              </section>
            );
          })
        )}

        {list.lines.length > 0 && (
          <Button variant="outline" size="lg" className="w-full lg:max-w-md" startIcon={<ReceiptText className="h-5 w-5" />} disabled={chosen.length === 0} onClick={handleBill}>
            I bought these: make a stock bill
          </Button>
        )}
        {list.lines.length > 0 && list.unknown.length > 0 && (
          <p className="px-1 text-label text-muted">
            Not enough history yet for: {list.unknown.slice(0, 12).map((u) => u.name).join(", ")}
            {list.unknown.length > 12 ? ` and ${list.unknown.length - 12} more` : ""}. An item joins once a recipe uses it, it has been bought on three days, or it reaches a low-stock limit.
          </p>
        )}
      </PageBody>

      {chosen.length > 0 && (
        <FloatingBar>
          <div className="mx-auto flex gap-2 lg:max-w-md">
            <Button variant="outline" size="lg" className="px-4 shadow-2" aria-label="Copy the list" onClick={handleCopy}>
              <Copy className="h-5 w-5" />
            </Button>
            <a
              href={whatsappLink(message(chosen))}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-field bg-brand px-5 text-base font-semibold text-brand-ink shadow-2 active:bg-brand-strong"
            >
              <MessageCircle className="h-5 w-5" /> Send on WhatsApp
            </a>
          </div>
        </FloatingBar>
      )}
    </>
  );
}
