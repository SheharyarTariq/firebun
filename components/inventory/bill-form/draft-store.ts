"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { EntryUnit } from "@/utils/helper";

export type PriceMode = "total" | "unit";

/** One line as it is being typed; numbers stay text until the bill is saved. */
export interface DraftLine {
  key: string;
  itemId: number;
  qty: string;
  /** null = whatever the item was bought in last time. */
  unit: EntryUnit | null;
  price: string;
  priceMode: PriceMode;
}

export interface BillDraft {
  /** localStorage belongs to the browser, not the account (see the counter's cart). */
  shopId: number | null;
  /** Sent with the bill so a double tap or a retry saves it once. */
  clientId: string;
  supplier: string;
  /** null = today, so a bill left open overnight does not keep yesterday's date by accident. */
  billDate: string | null;
  note: string;
  /** What the paper says, to check the typing against. Never saved with the bill. */
  paperTotal: string;
  lines: DraftLine[];

  /** Keeps the draft only if it belongs to `shopId`; otherwise starts an empty one for it. */
  bindShop: (shopId: number) => void;
  set: (patch: Partial<Pick<BillDraft, "supplier" | "billDate" | "note" | "paperTotal">>) => void;
  /**
   * Adds items, with amounts when they come from the buying list or an expense. A line that has
   * no price yet takes the new amounts; one with a price is being copied from paper and is left
   * alone, so a new price for it becomes a second line. Returns how many amounts were left out.
   */
  addItems: (items: { itemId: number; qty?: string; unit?: EntryUnit; price?: string }[]) => number;
  updateLine: (key: string, patch: Partial<Omit<DraftLine, "key" | "itemId">>) => void;
  removeLine: (key: string) => void;
  /** The same item again, for a second price on one bill. */
  duplicateLine: (key: string) => void;
  clear: () => void;
}

/** A bill nobody finished for this long is not going to be. */
const DRAFT_TTL_MS = 3 * 24 * 60 * 60 * 1000;

/** `crypto.randomUUID` is missing on plain http (a phone on the shop's Wi-Fi) and in old browsers. */
function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // The server only takes a real version 4 UUID.
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => {
    const n = Number(c);
    return (n ^ (Math.floor(Math.random() * 16) >> (n / 4))).toString(16);
  });
}

const empty = () => ({
  clientId: newId(),
  supplier: "",
  billDate: null as string | null,
  note: "",
  paperTotal: "",
  lines: [] as DraftLine[],
});

const newLine = (itemId: number): DraftLine => ({
  key: newId(),
  itemId,
  qty: "",
  unit: null,
  price: "",
  priceMode: "total",
});

/** The bill being entered. It survives a phone call, a reload or the browser being closed. */
export const useBillDraft = create<BillDraft>()(
  persist(
    (set, get) => ({
      ...empty(),
      shopId: null,

      bindShop: (shopId) => set((state) => (state.shopId === shopId ? state : { ...empty(), shopId })),
      set: (patch) => set(patch),
      addItems: (items) => {
        const lines = [...get().lines];
        let left = 0;
        for (const { itemId, ...amounts } of items) {
          const given = Object.fromEntries(Object.entries(amounts).filter(([, value]) => value !== undefined && value !== ""));
          const open = lines.findIndex((l) => l.itemId === itemId && l.price === "");
          if (open >= 0) lines[open] = { ...lines[open], ...given };
          else if (given.price !== undefined || !lines.some((l) => l.itemId === itemId)) lines.push({ ...newLine(itemId), ...given });
          else if (Object.keys(given).length > 0) left++;
        }
        set({ lines });
        return left;
      },
      updateLine: (key, patch) => set((state) => ({ lines: state.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) })),
      removeLine: (key) => set((state) => ({ lines: state.lines.filter((l) => l.key !== key) })),
      duplicateLine: (key) =>
        set((state) => {
          const at = state.lines.findIndex((l) => l.key === key);
          if (at < 0) return state;
          const lines = [...state.lines];
          lines.splice(at + 1, 0, { ...newLine(lines[at].itemId), unit: lines[at].unit });
          return { lines };
        }),
      clear: () => set(empty()),
    }),
    {
      name: "firebun-bill",
      storage: createJSONStorage(() => localStorage),
      merge: (persisted, current) => {
        const saved = persisted as Partial<BillDraft & { savedAt?: number }> | undefined;
        if (!saved || typeof saved.savedAt !== "number" || Date.now() - saved.savedAt > DRAFT_TTL_MS) return current;
        return { ...current, ...saved };
      },
      partialize: (state) => ({
        savedAt: Date.now(),
        shopId: state.shopId,
        clientId: state.clientId,
        supplier: state.supplier,
        billDate: state.billDate,
        note: state.note,
        paperTotal: state.paperTotal,
        lines: state.lines,
      }),
    }
  )
);
