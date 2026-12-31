CREATE TABLE "catalog_products" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "catalog_products_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"brand" text,
	"category" text NOT NULL,
	"base_unit" text NOT NULL,
	"display_unit" text NOT NULL,
	"pack_size" numeric(14, 3),
	"pack_label" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catalog_products_category_check" CHECK ("catalog_products"."category" in ('frozen', 'meat', 'dairy', 'bread', 'sauces', 'spices', 'grocery', 'vegetables', 'oil', 'drinks', 'packaging', 'other')),
	CONSTRAINT "catalog_products_base_unit_check" CHECK ("catalog_products"."base_unit" in ('g', 'ml', 'pcs')),
	CONSTRAINT "catalog_products_display_unit_check" CHECK ("catalog_products"."display_unit" in ('kg', 'g', 'L', 'ml', 'pcs')),
	CONSTRAINT "catalog_products_pack_size_check" CHECK ("catalog_products"."pack_size" is null or "catalog_products"."pack_size" > 0)
);
--> statement-breakpoint
ALTER TABLE "catalog_products" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "purchase_bills" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "purchase_bills_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"shop_id" integer NOT NULL,
	"client_id" uuid NOT NULL,
	"supplier_id" integer,
	"bill_date" date NOT NULL,
	"note" text,
	"created_by" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_bills_shop_id_id_key" UNIQUE("shop_id","id")
);
--> statement-breakpoint
ALTER TABLE "purchase_bills" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "suppliers_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"shop_id" integer NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "suppliers_shop_id_id_key" UNIQUE("shop_id","id")
);
--> statement-breakpoint
ALTER TABLE "suppliers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "shops" DROP CONSTRAINT "shops_status_check";--> statement-breakpoint
ALTER TABLE "shops" ADD COLUMN "registered_from" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "city" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "area" text;--> statement-breakpoint
ALTER TABLE "inventory_items" ADD COLUMN "catalog_product_id" integer;--> statement-breakpoint
ALTER TABLE "inventory_items" ADD COLUMN "catalog_skipped" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "inventory_purchases" ADD COLUMN "bill_id" integer;--> statement-breakpoint
ALTER TABLE "purchase_bills" ADD CONSTRAINT "purchase_bills_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_bills" ADD CONSTRAINT "purchase_bills_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_bills" ADD CONSTRAINT "purchase_bills_supplier_fk" FOREIGN KEY ("shop_id","supplier_id") REFERENCES "public"."suppliers"("shop_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "catalog_products_name_idx" ON "catalog_products" USING btree ("name");--> statement-breakpoint
CREATE INDEX "catalog_products_category_idx" ON "catalog_products" USING btree ("is_active","category","name");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_bills_client_id_idx" ON "purchase_bills" USING btree ("shop_id","client_id");--> statement-breakpoint
CREATE INDEX "purchase_bills_date_idx" ON "purchase_bills" USING btree ("shop_id","bill_date");--> statement-breakpoint
CREATE INDEX "purchase_bills_supplier_idx" ON "purchase_bills" USING btree ("supplier_id");--> statement-breakpoint
CREATE UNIQUE INDEX "suppliers_shop_name_idx" ON "suppliers" USING btree ("shop_id","name");--> statement-breakpoint
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_catalog_product_id_catalog_products_id_fk" FOREIGN KEY ("catalog_product_id") REFERENCES "public"."catalog_products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_purchases" ADD CONSTRAINT "inventory_purchases_bill_fk" FOREIGN KEY ("shop_id","bill_id") REFERENCES "public"."purchase_bills"("shop_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inventory_items_catalog_idx" ON "inventory_items" USING btree ("catalog_product_id");--> statement-breakpoint
CREATE INDEX "inventory_purchases_bill_idx" ON "inventory_purchases" USING btree ("bill_id");--> statement-breakpoint
ALTER TABLE "shops" ADD CONSTRAINT "shops_status_check" CHECK ("shops"."status" in ('pending', 'active', 'suspended'));--> statement-breakpoint

-- Suppliers typed on earlier purchases start the shop's supplier list. The purchases themselves
-- are left as they are: they keep the name as text and have no bill.
INSERT INTO "suppliers" ("shop_id", "name")
SELECT DISTINCT "shop_id", upper(btrim(regexp_replace("supplier", '\s+', ' ', 'g')))
FROM "inventory_purchases"
WHERE btrim(coalesce("supplier", '')) <> '';
