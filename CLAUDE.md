# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## What this is

**Fire Bun** — a mobile-first web app for fast-food shops in Pakistan (PKR). Staff take orders
and print bills on an Android phone; a shop's admin manages inventory, the menu (with recipes
that deduct inventory), expenses and finance reports. It is **multi-tenant**: independent shops
share one deployment and one sign-in page, and a super admin creates shops and sees their figures
(see **Tenancy** below). Fire Bun itself is shop 1. The full design, data model,
business rules and phased build plan are in `~/.claude/plans/i-want-to-create-compressed-mccarthy.md`
(approved 2026-09-16). Phases: 0 Foundation ✅ · 1 Inventory ✅ · 2 Menu & recipes ✅ · 3 POS & orders ✅ ·
4 Printing ✅ (G3 prints over Web Bluetooth; live at https://firebun.vercel.app) · 5 Expenses & finance ✅ ·
6 Hardening (staff accounts, change password, shop settings and ready-made item pictures already done;
remaining: photos a shop uploads itself, nightly DB dump, public menu page).

## Critical: Next.js 16 — verify APIs against bundled docs

This project runs **Next.js 16.2.7** (App Router) on **React 19.2** and **Tailwind CSS v4**. These are newer than typical training data, and Next.js 16 ships breaking changes. Before writing or changing framework code, read the relevant guide in `node_modules/next/dist/docs/` rather than relying on memorized APIs. Useful entry points:

- `node_modules/next/dist/docs/01-app/01-getting-started/` — App Router fundamentals (`07-mutating-data.md`, `16-proxy.md`)
- `node_modules/next/dist/docs/01-app/03-api-reference/` — exact current API signatures
- `node_modules/next/dist/docs/01-app/02-guides/` — task-oriented guides (`authentication.md`, `progressive-web-apps.md`)

Already-verified facts: `proxy.ts` replaces `middleware.ts` (Node runtime); `cookies()`, `params`,
`searchParams` are Promises; Server Actions use `'use server'` files; `app/manifest.ts` serves the
PWA manifest; `cacheComponents` stays off.

## Commands

```bash
npm run dev          # dev server at http://localhost:3000
npm run build        # production build
npm run start        # serve the production build
npm run lint         # ESLint (flat config)
npm run typecheck    # tsc --noEmit
npm run db:generate -- --name <change>   # drizzle-kit: write drizzle/NNNN_<change>.sql from db/schema (always pass --name)
npm run db:migrate   # apply migrations (needs DIRECT_URL / DATABASE_URL in .env.local)
npm run db:seed      # the common product list (only while empty); shop 1's admin (admin@gmail.com / Admin@123 unless SEED_ADMIN_* set), settings, printed menu, stock; the super admin only when SEED_SUPER_ADMIN_* is set
npm run db:studio    # Drizzle Studio
```

Migrations are numbered sequentially (`0000_init.sql`, `0001_…`, …) and committed. Claude runs
generate/migrate/seed itself; never hand SQL to the user.

There is no test runner. Verification = typecheck + lint + build + walking through the app.

## Stack

- **Data**: Supabase Postgres via Drizzle ORM + **`pg`** (node-postgres) (`db/index.ts` → `getDb()`,
  lazy, `casing: "snake_case"`). The app always uses Supabase's **transaction pooler (6543)**:
  `transactionPoolerUrl()` in `db/pool.ts` rewrites the session-pooler `DATABASE_URL` (5432) so
  no environment can end up on session mode, where paused Vercel copies filled the pool and took
  the app down on 2026-09-20/21 (`EMAXCONNSESSION`, visible only in the pooler's `supavisor_logs`).
  `attachDatabasePool` (`@vercel/functions`) closes idle connections before Vercel pauses a copy.
  Pool: `max: 5`, `idleTimeoutMillis: 5000`; Supavisor `default_pool_size` is 40. The previous
  driver, postgres.js, hung on the transaction pooler because it pipelines queries — do not bring
  it back. Never call `getDb()` inside a transaction body — pass `tx`. Bump `POOL_VERSION` when
  pool options change. Migrations (`drizzle.config.ts`) and the seed use `DIRECT_URL` on session
  mode. Schema in `db/schema/*`, migrations in `drizzle/`. Every table has `.enableRLS()` (no
  policies; the app's `postgres` role bypasses it) — add it to new tables too.
- **Auth**: email + password (`bcryptjs`), `jose` HS256 JWT in an httpOnly cookie (`fb_session`,
  30 days). `proxy.ts` does the optimistic redirect (each role to `routes.ui.homeFor(role)`);
  `server/auth/dal.ts` is the real guard used by every page, layout, Server Action and Route
  Handler: `requireShopUser` / `requireShopAdmin` for shop screens, `requireSuperAdmin` for
  `/platform`, `loadSessionUser` + `asShopUser` in Route Handlers (401/403 instead of redirects).
  Roles: `admin` (everything in their shop), `staff` (counter, orders, expenses) and `super_admin`
  (the platform, no shop). No self-signup: the super admin creates shops and their admins, a
  shop's admins create its staff at `/users`; everyone can change their own password.
- **Tenancy (the rule every query follows)**: `shops` table; **every shop-owned table has
  `shop_id`** (child tables too). Every function in `server/<feature>/queries.ts` / `service.ts`
  takes a `ShopId` (or a `ShopUser`) **from a guard, never from request input**, and every
  statement filters on it: lookups by id are `and(eq(t.id, id), eq(t.shopId, shopId))`, inserts
  stamp it, so a record id from another shop is simply "not found". `ShopId` is a branded number
  (`server/auth/shop.ts`) that only the guards or `trustedShopId` (after the platform looked the
  shop up) produce. RESTRICT/CASCADE links are two-column FKs `(shop_id, x_id) → parent (shop_id,
  id)` (each parent has `unique (shop_id, id)`), so the database refuses a row linking two shops;
  the SET NULL links (`order_items.menu_item_id / variant_id / deal_slot_id`, `orders.customer_id`)
  and `stock_movements.reference_id` (no FK) are guarded by shop filters in code — keep them.
  Per shop, not global: order numbers (`daily_counters` key), `orders.client_id`, customer phone,
  menu slug, `settings` (one row per shop, keyed by `shop_id`), category order, the last-admin
  rule. Global: `users.email` (the email alone picks the shop at sign-in) and every row id.
  RLS has no policies and the app role bypasses it, so isolation lives entirely in these queries.
  The JWT carries no shop: `loadSessionUser` reads `users.shop_id` and `shops.status` from the
  database on every request, which is also how suspending a shop locks out its open sessions.
  Verified 2026-12-30 by driving every id-taking service as shop A with shop B's ids (all
  refused, B byte-identical) — rerun that kind of check after adding a feature.
- **Platform (super admin)**: `app/platform/*` (no tab bar), `server/platform/queries.ts`
  (per-shop totals grouped by `shop_id`, same money rules as Finance; purchases by ingredient)
  and `service.ts` (`createShop` = shop + settings + first admin in one transaction;
  suspend/reactivate; add, reset or deactivate a shop's admins). It is read-only for a shop's
  data: no menu, stock, order or staff changes. The shop page reuses `getFinanceReport` and
  `FinanceReportView` (`tabLinks={false}`). New shops start empty. `config.appName` is the
  platform's name (sign-in, tab titles, install name); a shop's own name is `settings.shopName`.
- **Common product list** (`catalog_products`, `server/catalog/`): the only business table without
  `shop_id`. Shops read it, only `requireSuperAdmin` actions write it. `inventory_items` points at
  it with `catalog_product_id` (SET NULL), matched automatically on the same name **and** base
  unit, otherwise by the super admin at `/platform/products` ("Added by shops": add, match, skip).
  Matching writes only `catalog_product_id` / `catalog_skipped`; a shop's names, units, stock, costs
  and recipes never move, and one shop's own item is never shown to another shop. A product's unit
  locks once an item uses it. Lock order is **product before item** (`findProductByName` and
  `addProductsToShop` hold the product `for share`), or matching and editing deadlock.
- **Demand** (`/platform/demand`, `server/platform/demand.ts`): purchases across shops by product,
  with city filter and a page per product (each shop's usual amount, price, next expected buy,
  call/WhatsApp). Unmatched items are listed apart so totals always equal the shops' purchases.
  Never put a shop's income, profit or customers there.
- **Joining**: the super admin creates shops (`createShop`, active) or a shop registers itself at
  `/auth/register` (`registerShop`, status `pending`): it cannot sign in until approved on
  `/platform`, and Reject deletes only a shop still `pending`. Limits, under an advisory lock: 50
  waiting in all, 5 per sender (`shops.registered_from`, an HMAC of the address, cleared on
  approval), plus a hidden trap field. An empty shop sees `components/setup-checklist`.
  `settings.city` / `area` are saved through `capsName`.
- **Reads/writes**: Server Components → `server/<feature>/queries.ts`; Client → Server Actions in
  `app/.../actions.ts` → `server/<feature>/service.ts`, wrapped with `validatedAction`/`runAction`
  from `server/run-action.ts`. See the `web-api-patterns` skill.
- **Inventory ledger**: `server/inventory/service.ts#applyMovement` is the only way stock changes
  (orders will call it too). `recomputeItem` replays the ledger after anything is deleted
  (`deletePurchase`, `deleteMovement` for opening/count/wastage rows, `deleteOrder`).
  Quantities can be typed in display units or in the item's optional pack (`pack_size` in base
  units + `pack_label`); helpers `entryUnitOptions` / `entryQtyToBase` in `utils/helper`. There is
  no "opening stock" form: starting stock is entered with Count (no cost) or Purchase.
- **Stock bills and suppliers**: `recordBill` saves a whole bill or nothing, locks items in id
  order and shares its line function with `recordPurchase`. `client_id` makes a retry save once; a
  retry whose contents **changed** is refused rather than reported as saved. The supplier's name
  stays on each purchase line because Finance and the CSV read it. `deleteBill` replays each item
  with `recomputeItem`; suppliers with bills are hidden, not deleted. The unfinished bill lives in
  `components/inventory/bill-form/draft-store` (localStorage, per shop, like the cart).
- **What to buy** (`server/inventory/to-buy.ts` + `planPurchase` in `utils/buying`): items sold
  through recipes go by average use over the last 14 open days (counted from the item's first
  sale) for the rest of today plus N days; others by buying rhythm; anything at its low-stock
  limit is always topped up to it. Too little history is said, not guessed.
- **Warnings never block** (`utils/buying`): price 1.4× off last time, a recipe line over 1 kg/1 L
  or 10 packs, and an expense that names stock ("Record as stock bill"; admins only).
- **Deleting records** (admin only, every rule lives in the service): purchases and manual
  ledger rows always; inventory items unless a recipe uses them or orders consumed them
  (→ archive); menu items unless a deal offers one of their sizes (→ hide); **sizes always, unless a
  deal offers one or it is the item's last** — past orders do not block, see below; **deal slots
  always, unless it is the deal's last** (a deal with nothing in it cannot be sold, so
  `placeOrder` would refuse it on the counter); categories
  only when empty; orders only once cancelled; staff accounts only when nothing references them
  (→ deactivate). UI: trash icon in the edit sheet footer + `ConfirmSheet`; blocked reasons
  are computed in the details query (`recipeUsages`, `usedInOrders`, `deleteCost`, `orderLines`,
  `dealUses`, `soldLinesByVariant`, `variantDealUsages`) so the sheet explains before the tap.
- **A sold menu item can be deleted too**, on the same basis. `order_items.menu_item_id` is
  nullable `SET NULL` alongside `variant_id`, and **`deal_slot_id` is `SET NULL` as well** —
  deleting a deal removes its sizes, `deal_slots` cascade from those, and RESTRICT there would
  take the whole delete down with a bare FK error. `getOrderDetails` joins no menu table at
  all, so bills are unaffected; verified by deleting a sold item and a sold deal and watching
  income, ingredient cost and top sellers stay identical. A deal that offers the item still
  blocks (→ hide), and the confirmation counts the sizes and recipe lines that go with it.
- **A sold size can be deleted; the order line is the record**: `order_items.variant_id` is
  nullable with `ON DELETE SET NULL`, and `name_snapshot` / `variant_name_snapshot` /
  `unit_price_snapshot` on the row are what bills, the orders list and every finance figure
  actually read — verified by deleting a sold size and watching income and top sellers stay
  identical. NULL there means "that size was deleted". A **sole size** shows no delete control
  at all — that sheet is the item's price, so deleting belongs to the item.
- **A placed order depends on nothing in the menu.** `menu_item_id`, `variant_id` and
  `deal_slot_id` on `order_items` are kept (nullable, `SET NULL`) for future per-item analytics,
  but **no code reads them** — bills, the orders list, finance, ingredient cost and top sellers
  all read the snapshots on the row. **Repeat order was removed on 2026-09-28** for exactly this
  reason: it was the single thing tying an order to the live menu, and every deletion rule above
  needed a guard that existed only so Repeat could not rebuild a broken cart. Do not reintroduce
  it without accepting those guards back. The cart's own bad-line lookup
  (`String(l.variantId) === badId` in `components/pos/cart-sheet`) stays — a cart sitting in
  localStorage can still go stale while an item is deleted.
- **Archiving an inventory item needs the same clearance as deleting it**: `updateItem` refuses
  `isActive: false` while any recipe names the item, because `placeOrder` deducts from the recipe
  without ever reading that flag and `countInventoryAttention` only counts active items — an
  archived-but-cooked ingredient would drain with no badge to show it. So an archived item never
  has recipes and nothing can deduct it. `components/inventory/item-form-sheet` runs both exits
  through one `ConfirmSheet`: recipes are listed first with a per-row **Remove**
  (`removeRecipeLineAction`, which revalidates so the sheet turns into a real Delete/Archive),
  "Archive instead" appears only once nothing blocks it, and the "In use" toggle opens that same
  sheet rather than staging a save the server would refuse. Deleting an item also deletes its
  purchases, which changes past finance reports, so the confirmation names the rupees.
- **No website switch**: there is no public menu page, so `show_on_public_menu` has no toggle; the
  saved value is passed through unchanged.
- **Menu**: `server/menu/service.ts` owns categories (reorder renumbers 0..n-1), items (slug
  auto-unique), variants (≥1 active size; delete blocked only by a deal, never by past orders), recipes
  (upsert per variant+ingredient, `copyRecipe` between sizes) and deal slots/options (single-kind
  variants only). `setItemAvailability` is the sold-out toggle staff will also use from the POS.
  Item order is per category (`menu_items.sort_order`) and set by admins on the Counter's
  **Arrange** mode (`components/pos/arrange-grid`, `@dnd-kit`, drag by the grip or "to top");
  `reorderMenuItems` receives only the counter's active items, so hidden ones keep their slots.
  Moving an item to another category puts it last there.
- **Item pictures** are a fixed library that ships with the app: `utils/food-images` lists them
  (key, label, group, the words that suggest them) and the files are `public/assets/food/<key>.webp`
  (168px WebP from Microsoft's MIT Fluent Emoji; licence beside them). `menu_items.image_url` holds
  the path, and the schema accepts only library paths or null. Browsers and `public/sw.js` keep
  these files for good, so **a changed picture needs a new key, and a key in use is never removed**.
  `suggestFoodImage` picks from the last telling word of the name (PIZZA FRIES → fries), a deal from
  the first thing in its description, then the category; a new item follows its name until somebody
  picks. "Add pictures to N items" on Menu (`addSuggestedImages`) fills only items without one.
  Draw them with `ItemPicture`. On the counter card the picture sits in the empty left of the
  action row (beside the price while the stepper shows), so it adds no height — keep it that way.
- **Orders**: `server/orders/service.ts#placeOrder` is one transaction: idempotent by `clientId`,
  re-prices from the DB, enforces the staff discount cap, expands deal slot choices into child
  lines (price 0), numbers per business day via `daily_counters`, and deducts stock with
  `applyMovement("sale", unitCost: "current")`. A null `paymentMethod` means **not paid yet** on
  any order type — delivery COD, or food taken on credit — and the order is `pending` until
  `markOrderPaid`. `cancelOrder` optionally restocks with `sale_reversal` rows;
  `cancelDenialReason` holds the staff/admin rule (also used by the page).
- **Putting an order's stock back always goes through `stockStillOut`** (`server/orders/service.ts`):
  every `sale` row netted against every `sale_reversal` the order already has, with the average
  cost of what is still out. Editing and cancelling both use it. Until 2026-12-30 cancelling
  replayed the `sale` rows alone, so an order edited and then cancelled with restock got its
  first deduction back twice (3 burgers edited to 1 then cancelled returned 400 g of cheese for
  300 g taken) — never read `sale` rows on their own to mean "what this order took".
- **Orders list dates**: `/orders?date=` is one business day (‹ › arrows); `?from=&to=` is an
  inclusive span (calendar button → `components/orders/date-range-sheet`), capped at 92 days in
  the page and grouped by business date on screen because `daily_seq` restarts every day.
  `listOrders` / `getOrderSummary` both take `{ from, to }`; one day is `from === to`.
- **Marking an order unpaid** (`markOrderUnpaid`): undoes a payment that was never taken — the
  counter tapped Cash, the customer walked, and it surfaced days later. Cancelling would be
  wrong; the food went out and the money is owed. Same `editDenialReason` gate. It only flips
  `status` back to `pending` and clears `paymentMethod` / `paidAt` / `completedAt`, because
  income counts `completed` orders, the unpaid list and tab badge count `pending` ones, and a
  customer's balance is the sum of their pending orders — so the status alone makes all three
  agree again.
- **Editing an order** (`updateOrderItems`): change quantities, remove lines, add items. The
  order keeps its number and business date, so the customer's slip stays valid — that is the
  point of editing rather than cancelling and re-ringing. `editDenialReason` mirrors
  `cancelDenialReason`, so **one setting governs both**. Stock is reversed and re-deducted, never
  diffed: it reads what the order **still has out** by netting `sale` against `sale_reversal`
  rows, because reading the raw `sale` rows would re-credit ingredients an earlier edit already
  returned and a second edit would inflate stock. With `alreadyMade`, ingredients whose need
  dropped are written as **`wastage`** rather than returned — otherwise the loss would have to be
  recorded by hand per ingredient, which nobody does mid-service. `prepareLines` /
  `insertOrderLines` / `ingredientNeeds` / `deductIngredients` are shared with `placeOrder` so
  pricing and deduction cannot drift apart. Deal slot *contents* are not editable in place.
- **Credit (udhaar) and the customer book**: **every order needs a name or a phone** — one rule
  for all order types, paid now or later — and `placeOrder` files the customer by phone
  (`findOrCreateCustomer`) whenever one is given, so ordinary orders build the book too. A name
  with no number has nothing to file it under, so that order keeps its snapshot and joins no
  customer row; `customers.name` is nullable for the reverse case, a regular known only by their
  number, rendered through `customerLabel`. `components/pos/customer-block` is the one customer
  form for every order type (find, name, phone, optional address); its picker loads the book once
  (`listCustomersForPicker` — named A–Z, number-only last) and filters in the browser, so typing
  costs no round trips. **The phone is the identity** —
  `normalisePhone` (`utils/helper`) folds `0301-1234567` / `+92 301 1234567` / `0092…` to one
  key behind a unique index, and the order's own `customer_phone` snapshot is normalised the same
  way so the two always match. `orders.customer_id` is nullable `SET NULL`; the name and phone
  snapshots on the order are its record, so deleting a customer loses no history — but
  `deleteCustomer` still refuses while they owe, or the balance would vanish.
  **`/orders/unpaid` (`listUnpaidOrders`) has no date filter on purpose**: `countPendingOrders`
  drives the tab badge across all time while the orders screen loads one business day, so before
  this an unpaid order from Tuesday was counted but unreachable. Finance already excluded pending
  orders from income — that is the correct cash basis and needed no change.
- **Printing**: `utils/printing/receipt.ts` is pure (model → ESC/POS via
  `@point-of-sale/receipt-printer-encoder` v4, and → HTML for the print dialog); ASCII only
  (`toAscii`), 32 columns, plain-dash rules. `GET /api/orders/[id]/receipt?format=json|html`
  (`id` may be `sample`) is the only receipt endpoint and checks the session itself. Transports
  live in `utils/printing/adapters/` (Web Bluetooth via the vendored MIT file in
  `utils/printing/vendor/` — the npm package only exports a `browser` condition and breaks the
  SSR graph —, RawBT `intent:` URL, hidden-iframe print dialog); the per-phone choice is in
  localStorage (`utils/printing/prefs.ts`); `components/printing/use-printer.ts` is the hook.
  Auto-print runs inside the "Place order" tap's activation window so intents/Bluetooth are allowed.
- **Expenses & finance**: `server/expenses/service.ts` (staff may add when `staffCanAddExpenses`,
  only admins edit/delete; staff see only their own rows), `server/finance/queries.ts#getFinanceReport`
  (cash basis over inclusive business-date ranges: income from completed orders, spend = non-voided
  purchases + expenses, pending COD shown separately, ingredient cost from the cost snapshots of
  `orderCostRows` — `sale` **and** `sale_reversal` rows, so an edited order costs only its final
  version (counting sales alone charged it for every version; fixed 2026-12-30, which also
  corrects past reports) — top sellers from parent lines only, grouped by `upper()` of the
  name/size snapshots because lines sold before names went to capitals are mixed case). Period presets live in `utils/helper`
  (`rangeForPreset`, `PeriodPicker` component). Finance has four tabs under one layout —
  `/finance` (summary), `/finance/orders`, `/finance/purchases`, `/finance/expenses` — sharing the
  period in the URL (`periodSearch` in `utils/helper`); the tabs page 50 rows (`?page=`) through
  `DataTable` (`components/common`). Each tab and `GET /api/finance/export` (admin) read the same
  loaders (`exportOrders`/`exportPurchases`/`exportExpenses`), and the CSV columns live in
  `server/finance/exports.ts`, so the table and the file never disagree.
- **Cart**: `components/pos/cart-store.ts` (zustand, persisted to `localStorage` with a 3-hour
  expiry, one `clientId` per cart). Render cart-dependent UI only after `useHydrated()` is true.
  localStorage belongs to the browser, not the account: the cart records its `shopId`, the
  counter calls `bindShop` (another shop's cart is dropped), and Sign out clears it.
  Placing an order keeps the cashier on the counter (`PlacedBar` with Print / Open); single-price
  items add on tap, sized items add the size picked on their chips (per-size stepper, "…" opens the
  sheet on that size), deals open a sheet.
- **Error screens**: `app/(app)/error.tsx` (a screen failed; tab bar stays), `app/error.tsx` (the
  shared `(app)` layout failed — an error.tsx never wraps its own folder's layout) and
  `app/global-error.tsx` (root layout). All retry with `unstable_retry()` (Next 16.2; `reset()`
  does not re-fetch) and show the error `digest`, which matches the server log entry.
- **Client → action calls**: always `await callAction(someAction(...))` (`utils/call-action.ts`)
  inside `startTransition`; it turns offline/network failures into `{ ok: false }` toasts.
  `runAction` on the server does the same for unexpected errors (logged, generic message).
  It also calls `nudgeRefresh()` (`utils/refresh-nudge`): React can miss the wake-up of the refresh
  after an action and leave the old list on screen for seconds. Keep it until Next fixes that.
- **Loading & shells**: every route has a `loading.tsx` built from `PageSkeleton`
  (`components/layout/page-skeleton`) so the dark header never blanks. Finance and Expenses put
  their header + period picker in a route `layout.tsx` (client shell reads `useSearchParams`,
  `resolvePeriod` in `utils/helper`) so only the data area swaps per period.
- **Sheets**: mark the field to focus with `data-autofocus="true"` (focused after vaul's
  slide-in). Confirm steps render beside the form sheet (`open={open && !confirm}`), never by
  swapping the tree. `Button variant="header"` for buttons inside the dark header.
  Enter submits: form sheets pass `onSubmit={handleSubmit}` to `BottomSheet` (it wraps body +
  footer in a `<form>`) and the primary footer button is `type="submit"` with no `onClick`; a
  disabled/loading button blocks Enter. `ConfirmSheet` does this itself. Raw `<button>`s need
  `type="button"`, and an input that handles Enter itself must `preventDefault()`.
- **PWA**: `public/sw.js` (app shell + `/offline` fallback, registered by
  `components/pwa/register-sw` in production), `InstallCard` on More via `beforeinstallprompt`.
  `/offline` and `/sw.js` bypass the auth proxy.
- **Colour**: brand yellow/orange are fills only; brand-coloured text on light surfaces uses
  `text-brand-text`. Tokens are tuned for WCAG AA (`--muted`, `--danger`, `--success`).
- **`cn` drops custom text sizes**: tailwind-merge reads `text-label`, `text-body`, `text-title`…
  as colours, so a size and a colour in one `cn()` cancel each other. Fixing `utils/cn.ts` resizes
  text on every screen (owner's decision, not made); `Button` uses `text-[length:var(--text-label)]`.
- **Lint rules to respect**: no `setState` inside effects; no `Date.now()`/impure calls during
  render (compute on the server or in handlers).
- **Sheets with forms**: initialise state once; the parent remounts the sheet with a new `key` on
  each open.
- **Dev server**: only one `next dev` per folder (Next 16 refuses a second); check pages against the
  running one with a forged `fb_session` JWT (`jose`, `AUTH_SECRET`, sub = user id, tv = 0).
- **Names of things are stored in CAPITALS** (owner's decision, 2026-12-30): every service saves
  menu categories, items, deals, sizes, deal slot labels, inventory items, suppliers and expense
  categories through `capsName` (`utils/helper`: trim, collapse spaces, upper case), so "nuggets"
  and "NUGGETS" are one name. Duplicates are refused per shop with a message saying where the
  twin is (hidden/archived ones included — the answer is to turn the old one back on), backed by
  unique indexes on `(shop_id, name)` for inventory items, categories and menu items, and the
  existing `(menu_item_id, name)` on sizes. Migration `0009_names_in_capitals` rewrote saved names
  the same way (case-only twins got " 2", " 3"). **People's names** (customers, staff, the name
  on an order) still go through `titleCaseName`; the shop's name is as typed. Order-line
  snapshots were not rewritten. The single-price size is `DEFAULT_SIZE` ("REGULAR"); compare with
  `isDefaultSize()`, never `=== "Regular"`, because old snapshots still say "Regular". Name fields
  pass `caps` to `Input` (shows capitals as typed, phone keyboard in caps).
- **Field rows**: a button beside a field goes in `Input`'s `action` prop, and rows of labelled
  fields use `items-start`, never `items-end` — an error or hint under one field used to lift it
  out of line with its neighbour. Controls on a page (not in a sheet) cap at `lg:max-w-md`.
  Filled buttons go grey when disabled (not faded); a loading button keeps its colour.
- **UI**: Tailwind v4 tokens in `app/globals.css`, hand-built primitives in `components/common`,
  `vaul` bottom sheets, `lucide-react` icons, `react-hot-toast`. See `web-best-practices`.
- **Dates/money**: helpers in `utils/helper` (Asia/Karachi via `@date-fns/tz`, PKR formatting,
  unit conversion, `businessDateFor`).

## Environment

`.env.local` (see `.env.example`): `DATABASE_URL` (session pooler 5432), optional `DIRECT_URL`,
`AUTH_SECRET`, optional `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`, optional
`SEED_SUPER_ADMIN_EMAIL` / `SEED_SUPER_ADMIN_PASSWORD` (no default: that account sees every shop),
and the `NEXT_PUBLIC_SUPABASE_*`
keys for later Storage use. Public config lives in `config.ts`; secrets are read lazily in
`server/env.ts`. `npm run db:seed` also seeds shop 1's 27 starting inventory items, only while it has none
(`db/seed-data/inventory.ts`) with one pack each as opening stock.

## Conventions worth knowing

- Money `numeric(12,2)`, quantities `numeric(14,3)`, unit costs `numeric(14,6)`, all `mode: "number"`.
- Enum-like columns are `text({ enum })` + CHECK constraints, not Postgres enums.
- Stock is a ledger (`stock_movements`); `inventory_items.current_qty` is a cached sum updated in
  the same transaction. Never block a sale on stock; warn instead.
- Every menu item has ≥1 variant; price and recipe live on the variant. Deals are items of kind
  `deal` whose variant owns `deal_slots` → `deal_slot_options`.
- Orders carry `business_date` (shop time minus the cutoff hour) and a per-day `daily_seq`; a
  client-generated `client_id` makes placement idempotent.
- The `(admin)` route group has no URL prefix: `/inventory`, `/menu`, `/finance`, `/users`, `/settings`.
