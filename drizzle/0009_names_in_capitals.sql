-- Names of things are stored in capitals from now on (`capsName` in utils/helper), so
-- "nuggets", "Nuggets" and "NUGGETS" are one name and the unique indexes below can refuse a
-- second item. This rewrites the names already saved the same way the app now saves them:
-- inner runs of whitespace collapse to one space, the ends are trimmed, letters go to upper case.
--
-- Two existing rows that differ only by case would now share a name. The oldest keeps it and
-- the next ones get " 2", " 3"…, so the migration cannot fail on real data and nothing is
-- merged behind the owner's back (merging would move stock, purchases and sales between rows).
--
-- Order lines are NOT touched: their name and size snapshots are the record of what was sold.
-- Top sellers group them case-blind instead, and bills recognise "Regular" in any case.

-- Inventory items: one name per shop.
UPDATE "inventory_items" AS t
SET "name" = s."new_name"
FROM (
  SELECT "id",
    "base" || CASE WHEN "n" > 1 THEN ' ' || "n" ELSE '' END AS "new_name"
  FROM (
    SELECT "id", "base", row_number() OVER (PARTITION BY "shop_id", "base" ORDER BY "id") AS "n"
    FROM (SELECT "id", "shop_id", upper(btrim(regexp_replace("name", '\s+', ' ', 'g'))) AS "base" FROM "inventory_items") AS x
  ) AS y
) AS s
WHERE t."id" = s."id" AND t."name" IS DISTINCT FROM s."new_name";--> statement-breakpoint

-- Menu categories: one name per shop.
UPDATE "menu_categories" AS t
SET "name" = s."new_name"
FROM (
  SELECT "id",
    "base" || CASE WHEN "n" > 1 THEN ' ' || "n" ELSE '' END AS "new_name"
  FROM (
    SELECT "id", "base", row_number() OVER (PARTITION BY "shop_id", "base" ORDER BY "id") AS "n"
    FROM (SELECT "id", "shop_id", upper(btrim(regexp_replace("name", '\s+', ' ', 'g'))) AS "base" FROM "menu_categories") AS x
  ) AS y
) AS s
WHERE t."id" = s."id" AND t."name" IS DISTINCT FROM s."new_name";--> statement-breakpoint

-- Menu items and deals: one name per shop.
UPDATE "menu_items" AS t
SET "name" = s."new_name"
FROM (
  SELECT "id",
    "base" || CASE WHEN "n" > 1 THEN ' ' || "n" ELSE '' END AS "new_name"
  FROM (
    SELECT "id", "base", row_number() OVER (PARTITION BY "shop_id", "base" ORDER BY "id") AS "n"
    FROM (SELECT "id", "shop_id", upper(btrim(regexp_replace("name", '\s+', ' ', 'g'))) AS "base" FROM "menu_items") AS x
  ) AS y
) AS s
WHERE t."id" = s."id" AND t."name" IS DISTINCT FROM s."new_name";--> statement-breakpoint

-- Sizes: one name per item. Their unique index is case-sensitive and checked row by row, so
-- "Large" turning into "LARGE" beside an existing "LARGE" would trip it halfway through the
-- update; it is dropped for the rewrite and rebuilt exactly as 0000 made it.
DROP INDEX "menu_item_variants_item_name_idx";--> statement-breakpoint
UPDATE "menu_item_variants" AS t
SET "name" = s."new_name"
FROM (
  SELECT "id",
    "base" || CASE WHEN "n" > 1 THEN ' ' || "n" ELSE '' END AS "new_name"
  FROM (
    SELECT "id", "base", row_number() OVER (PARTITION BY "menu_item_id", "base" ORDER BY "id") AS "n"
    FROM (SELECT "id", "menu_item_id", upper(btrim(regexp_replace("name", '\s+', ' ', 'g'))) AS "base" FROM "menu_item_variants") AS x
  ) AS y
) AS s
WHERE t."id" = s."id" AND t."name" IS DISTINCT FROM s."new_name";--> statement-breakpoint
CREATE UNIQUE INDEX "menu_item_variants_item_name_idx" ON "menu_item_variants" USING btree ("menu_item_id","name");--> statement-breakpoint

-- Deal slots, suppliers and expense categories have no uniqueness; capitals are what make
-- "rent" and "Rent" one category in the reports and one chip on the form.
UPDATE "deal_slots" SET "label" = upper(btrim(regexp_replace("label", '\s+', ' ', 'g')))
WHERE "label" IS DISTINCT FROM upper(btrim(regexp_replace("label", '\s+', ' ', 'g')));--> statement-breakpoint
UPDATE "inventory_purchases" SET "supplier" = upper(btrim(regexp_replace("supplier", '\s+', ' ', 'g')))
WHERE "supplier" IS NOT NULL AND "supplier" IS DISTINCT FROM upper(btrim(regexp_replace("supplier", '\s+', ' ', 'g')));--> statement-breakpoint
UPDATE "expenses" SET "category" = upper(btrim(regexp_replace("category", '\s+', ' ', 'g')))
WHERE "category" IS DISTINCT FROM upper(btrim(regexp_replace("category", '\s+', ' ', 'g')));--> statement-breakpoint

ALTER TABLE "menu_item_variants" ALTER COLUMN "name" SET DEFAULT 'REGULAR';--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_items_shop_name_idx" ON "inventory_items" USING btree ("shop_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "menu_categories_shop_name_idx" ON "menu_categories" USING btree ("shop_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "menu_items_shop_name_idx" ON "menu_items" USING btree ("shop_id","name");
