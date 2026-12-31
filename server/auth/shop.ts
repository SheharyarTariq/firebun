/**
 * Tenancy: which shop a request may touch.
 *
 * Every function in `server/<feature>/queries.ts` and `service.ts` that reads or writes shop
 * data takes a `ShopId` (or a `ShopUser`, which carries one) and filters every statement on
 * it — lookups by id become `and(eq(t.id, id), eq(t.shopId, shopId))`, inserts stamp it. A
 * record id from the browser therefore only ever reaches rows of the caller's own shop; one
 * from another shop is simply "not found".
 *
 * `ShopId` is a branded number so a plain number — a URL segment, a form field — cannot be
 * passed where a shop is expected: it only comes from the guards in `dal.ts`
 * (`requireShopUser`, `requireShopAdmin`) or, for the super admin's read-only views, from
 * `trustedShopId` after the shop was looked up (`server/platform`).
 */
declare const shopIdBrand: unique symbol;
export type ShopId = number & { readonly [shopIdBrand]: true };

/**
 * Brands a shop id. Call it only with an id that came from the database for the signed-in
 * user (`dal.ts`) or from a super admin's verified shop lookup — never with request input.
 */
export function trustedShopId(id: number): ShopId {
  return id as ShopId;
}
