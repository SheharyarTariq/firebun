/** Units shared by a shop's stock (`inventory.ts`) and the common product list (`catalog.ts`). */
export const BASE_UNITS = ["g", "ml", "pcs"] as const;
export const DISPLAY_UNITS = ["kg", "g", "L", "ml", "pcs"] as const;
/** Units a quantity can be typed in: display units plus the item's own pack. */
export const ENTRY_UNITS = [...DISPLAY_UNITS, "pack"] as const;
