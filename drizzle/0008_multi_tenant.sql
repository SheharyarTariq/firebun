-- Multi-tenant: every shop-owned row gets shop_id. Hand-ordered (drizzle-kit's output adds
-- NOT NULL columns before any value exists and cannot name the old primary keys); the end
-- state matches meta/0008_snapshot.json. drizzle-kit runs the whole file in one
-- transaction, so a failure leaves the database exactly as it was.
--
-- Everything that exists today belongs to the first shop, Fire Bun (shops.id = 1): each new
-- column is added with DEFAULT 1 to fill existing rows, then the default is dropped so new
-- rows must say which shop they belong to.

-- 1. The shops table, and shop 1.
CREATE TABLE "shops" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "shops_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shops_status_check" CHECK ("shops"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
ALTER TABLE "shops" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
INSERT INTO "shops" ("id", "status") OVERRIDING SYSTEM VALUE VALUES (1, 'active');--> statement-breakpoint
ALTER TABLE "shops" ALTER COLUMN "id" RESTART WITH 2;--> statement-breakpoint

-- 2. Old single-shop constraints, foreign keys and indexes. They are recreated below with
--    shop_id in them.
ALTER TABLE "users" DROP CONSTRAINT "users_role_check";--> statement-breakpoint
ALTER TABLE "settings" DROP CONSTRAINT "settings_singleton_check";--> statement-breakpoint
ALTER TABLE "inventory_purchases" DROP CONSTRAINT "inventory_purchases_inventory_item_id_inventory_items_id_fk";--> statement-breakpoint
ALTER TABLE "stock_movements" DROP CONSTRAINT "stock_movements_inventory_item_id_inventory_items_id_fk";--> statement-breakpoint
ALTER TABLE "deal_slot_options" DROP CONSTRAINT "deal_slot_options_slot_id_deal_slots_id_fk";--> statement-breakpoint
ALTER TABLE "deal_slot_options" DROP CONSTRAINT "deal_slot_options_variant_id_menu_item_variants_id_fk";--> statement-breakpoint
ALTER TABLE "deal_slots" DROP CONSTRAINT "deal_slots_deal_variant_id_menu_item_variants_id_fk";--> statement-breakpoint
ALTER TABLE "menu_item_variants" DROP CONSTRAINT "menu_item_variants_menu_item_id_menu_items_id_fk";--> statement-breakpoint
ALTER TABLE "menu_items" DROP CONSTRAINT "menu_items_category_id_menu_categories_id_fk";--> statement-breakpoint
ALTER TABLE "recipes" DROP CONSTRAINT "recipes_variant_id_menu_item_variants_id_fk";--> statement-breakpoint
ALTER TABLE "recipes" DROP CONSTRAINT "recipes_inventory_item_id_inventory_items_id_fk";--> statement-breakpoint
ALTER TABLE "order_items" DROP CONSTRAINT "order_items_order_id_orders_id_fk";--> statement-breakpoint
ALTER TABLE "order_items" DROP CONSTRAINT "order_items_parent_order_item_id_order_items_id_fk";--> statement-breakpoint
DROP INDEX "inventory_items_active_name_idx";--> statement-breakpoint
DROP INDEX "inventory_purchases_date_idx";--> statement-breakpoint
DROP INDEX "menu_items_slug_idx";--> statement-breakpoint
DROP INDEX "customers_phone_idx";--> statement-breakpoint
DROP INDEX "customers_name_idx";--> statement-breakpoint
DROP INDEX "orders_business_date_seq_idx";--> statement-breakpoint
DROP INDEX "orders_client_id_idx";--> statement-breakpoint
DROP INDEX "orders_business_date_status_idx";--> statement-breakpoint
DROP INDEX "orders_pending_idx";--> statement-breakpoint
DROP INDEX "expenses_date_idx";--> statement-breakpoint

-- 3. shop_id everywhere, existing rows filed under shop 1.
ALTER TABLE "inventory_items" ADD COLUMN "shop_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "inventory_purchases" ADD COLUMN "shop_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "shop_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "menu_categories" ADD COLUMN "shop_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "menu_items" ADD COLUMN "shop_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "menu_item_variants" ADD COLUMN "shop_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "shop_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "deal_slots" ADD COLUMN "shop_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "deal_slot_options" ADD COLUMN "shop_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "shop_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_counters" ADD COLUMN "shop_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "shop_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "shop_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "shop_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "inventory_items" ALTER COLUMN "shop_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "inventory_purchases" ALTER COLUMN "shop_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "stock_movements" ALTER COLUMN "shop_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "menu_categories" ALTER COLUMN "shop_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "menu_items" ALTER COLUMN "shop_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "menu_item_variants" ALTER COLUMN "shop_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "recipes" ALTER COLUMN "shop_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "deal_slots" ALTER COLUMN "shop_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "deal_slot_options" ALTER COLUMN "shop_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "customers" ALTER COLUMN "shop_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "daily_counters" ALTER COLUMN "shop_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "shop_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "order_items" ALTER COLUMN "shop_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "expenses" ALTER COLUMN "shop_id" DROP DEFAULT;--> statement-breakpoint

-- Users: every existing account is Fire Bun's admin or staff. Only super admins have none.
ALTER TABLE "users" ADD COLUMN "shop_id" integer;--> statement-breakpoint
UPDATE "users" SET "shop_id" = 1;--> statement-breakpoint

-- Settings: the single row (id = 1) becomes shop 1's row, keyed by the shop.
ALTER TABLE "settings" ADD COLUMN "shop_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ALTER COLUMN "shop_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "settings" DROP CONSTRAINT "settings_pkey";--> statement-breakpoint
ALTER TABLE "settings" DROP COLUMN "id";--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_pkey" PRIMARY KEY("shop_id");--> statement-breakpoint

-- Order numbers: one counter per shop per business day.
ALTER TABLE "daily_counters" DROP CONSTRAINT "daily_counters_pkey";--> statement-breakpoint
ALTER TABLE "daily_counters" ADD CONSTRAINT "daily_counters_pkey" PRIMARY KEY("shop_id","business_date");--> statement-breakpoint

-- 4. unique (shop_id, id) on every parent: what the two-column foreign keys point at.
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_shop_id_id_key" UNIQUE("shop_id","id");--> statement-breakpoint
ALTER TABLE "menu_categories" ADD CONSTRAINT "menu_categories_shop_id_id_key" UNIQUE("shop_id","id");--> statement-breakpoint
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_shop_id_id_key" UNIQUE("shop_id","id");--> statement-breakpoint
ALTER TABLE "menu_item_variants" ADD CONSTRAINT "menu_item_variants_shop_id_id_key" UNIQUE("shop_id","id");--> statement-breakpoint
ALTER TABLE "deal_slots" ADD CONSTRAINT "deal_slots_shop_id_id_key" UNIQUE("shop_id","id");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_shop_id_id_key" UNIQUE("shop_id","id");--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_shop_id_id_key" UNIQUE("shop_id","id");--> statement-breakpoint

-- 5. Foreign keys: shop_id → shops on every table, and the two-column parent links.
ALTER TABLE "users" ADD CONSTRAINT "users_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_purchases" ADD CONSTRAINT "inventory_purchases_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_purchases" ADD CONSTRAINT "inventory_purchases_item_fk" FOREIGN KEY ("shop_id","inventory_item_id") REFERENCES "public"."inventory_items"("shop_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_item_fk" FOREIGN KEY ("shop_id","inventory_item_id") REFERENCES "public"."inventory_items"("shop_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_categories" ADD CONSTRAINT "menu_categories_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_category_fk" FOREIGN KEY ("shop_id","category_id") REFERENCES "public"."menu_categories"("shop_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_item_variants" ADD CONSTRAINT "menu_item_variants_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_item_variants" ADD CONSTRAINT "menu_item_variants_item_fk" FOREIGN KEY ("shop_id","menu_item_id") REFERENCES "public"."menu_items"("shop_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_variant_fk" FOREIGN KEY ("shop_id","variant_id") REFERENCES "public"."menu_item_variants"("shop_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_inventory_item_fk" FOREIGN KEY ("shop_id","inventory_item_id") REFERENCES "public"."inventory_items"("shop_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_slots" ADD CONSTRAINT "deal_slots_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_slots" ADD CONSTRAINT "deal_slots_deal_variant_fk" FOREIGN KEY ("shop_id","deal_variant_id") REFERENCES "public"."menu_item_variants"("shop_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_slot_options" ADD CONSTRAINT "deal_slot_options_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_slot_options" ADD CONSTRAINT "deal_slot_options_slot_fk" FOREIGN KEY ("shop_id","slot_id") REFERENCES "public"."deal_slots"("shop_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_slot_options" ADD CONSTRAINT "deal_slot_options_variant_fk" FOREIGN KEY ("shop_id","variant_id") REFERENCES "public"."menu_item_variants"("shop_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_counters" ADD CONSTRAINT "daily_counters_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_fk" FOREIGN KEY ("shop_id","order_id") REFERENCES "public"."orders"("shop_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_parent_fk" FOREIGN KEY ("shop_id","parent_order_item_id") REFERENCES "public"."order_items"("shop_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint

-- 6. Indexes, now led by shop_id where a screen filters by shop and date.
CREATE INDEX "users_shop_idx" ON "users" USING btree ("shop_id");--> statement-breakpoint
CREATE INDEX "menu_categories_shop_sort_idx" ON "menu_categories" USING btree ("shop_id","sort_order");--> statement-breakpoint
CREATE INDEX "inventory_items_active_name_idx" ON "inventory_items" USING btree ("shop_id","is_active","name");--> statement-breakpoint
CREATE INDEX "inventory_purchases_date_idx" ON "inventory_purchases" USING btree ("shop_id","purchase_date");--> statement-breakpoint
CREATE UNIQUE INDEX "menu_items_slug_idx" ON "menu_items" USING btree ("shop_id","slug") WHERE "menu_items"."slug" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "customers_phone_idx" ON "customers" USING btree ("shop_id","phone");--> statement-breakpoint
CREATE INDEX "customers_name_idx" ON "customers" USING btree ("shop_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "orders_business_date_seq_idx" ON "orders" USING btree ("shop_id","business_date","daily_seq");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_client_id_idx" ON "orders" USING btree ("shop_id","client_id");--> statement-breakpoint
CREATE INDEX "orders_business_date_status_idx" ON "orders" USING btree ("shop_id","business_date","status");--> statement-breakpoint
CREATE INDEX "orders_pending_idx" ON "orders" USING btree ("shop_id","created_at") WHERE "orders"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "expenses_date_idx" ON "expenses" USING btree ("shop_id","expense_date");--> statement-breakpoint

-- 7. Roles: super_admin, who alone has no shop.
ALTER TABLE "users" ADD CONSTRAINT "users_role_check" CHECK ("users"."role" in ('admin', 'staff', 'super_admin'));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_shop_role_check" CHECK (("users"."role" = 'super_admin') = ("users"."shop_id" is null));
