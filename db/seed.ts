/**
 * Idempotent seed for the first shop (Fire Bun): its admin, its settings row, the printed menu
 * and starting inventory — plus the platform's super admin when SEED_SUPER_ADMIN_* is set and
 * the common product list while that is empty.
 * Run with `npm run db:seed` after `npm run db:migrate`. Shops created later from /platform
 * start empty; nothing here runs for them.
 *
 * Builds its own client (instead of importing db/index.ts) because that module is
 * marked server-only and cannot be imported from a plain Node script.
 */
import { config as loadEnv } from "dotenv";
import { and, asc, count, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { hashPassword } from "@/server/auth/password";
import { capsName, DEFAULT_SIZE, slugify, toBaseQty, type BaseUnit, type DisplayUnit } from "@/utils/helper";
import { createPgPool } from "./pool";
import * as schema from "./schema";
import { CATALOG_PRODUCTS } from "./seed-data/catalog";
import { INVENTORY_ITEMS } from "./seed-data/inventory";
import {
  DEALS,
  DEALS_CATEGORY,
  MENU_CATEGORIES,
  type SeedSlotOption,
} from "./seed-data/menu";

loadEnv({ path: ".env.local" });

type Db = ReturnType<typeof createDb>;

/** One connection is plenty for a one-off local script (session pooler is fine here). */
function createDb(url: string) {
  const pool = createPgPool(url, 1);
  return { pool, db: drizzle(pool, { schema, casing: "snake_case" }) };
}

/** The first shop. Migration 0008 creates it, so this only inserts on a database built otherwise. */
async function seedShop(db: Db["db"]): Promise<number> {
  const [first] = await db.select({ id: schema.shops.id }).from(schema.shops).orderBy(asc(schema.shops.id)).limit(1);
  if (first) return first.id;
  const [created] = await db.insert(schema.shops).values({}).returning({ id: schema.shops.id });
  console.log(`• shops: created shop ${created.id}`);
  return created.id;
}

/**
 * The platform owner. No default password on purpose: this account sees every shop's
 * figures, so it is only created from SEED_SUPER_ADMIN_EMAIL / SEED_SUPER_ADMIN_PASSWORD.
 */
async function seedSuperAdmin(db: Db["db"]) {
  const existing = await db.query.users.findFirst({
    where: eq(schema.users.role, "super_admin"),
    columns: { email: true },
  });
  if (existing) {
    console.log(`• super admin: already present (${existing.email}), skipping`);
    return;
  }
  const email = process.env.SEED_SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_SUPER_ADMIN_PASSWORD;
  if (!email || !password) {
    console.log("• super admin: none yet — set SEED_SUPER_ADMIN_EMAIL and SEED_SUPER_ADMIN_PASSWORD and re-run");
    return;
  }
  const clash = await db.query.users.findFirst({ where: eq(schema.users.email, email), columns: { id: true } });
  if (clash) throw new Error(`Seed: ${email} already belongs to a shop account; pick another email for the super admin`);
  await db.insert(schema.users).values({
    name: "Super admin",
    email,
    passwordHash: await hashPassword(password),
    role: "super_admin",
    shopId: null,
  });
  console.log(`• super admin: created (${email})`);
}

async function seedAdmin(db: Db["db"], shopId: number) {
  const [{ value: userCount }] = await db
    .select({ value: count() })
    .from(schema.users)
    .where(eq(schema.users.shopId, shopId));
  if (userCount > 0) {
    console.log("• users: already present, skipping");
    return;
  }

  const email = (process.env.SEED_ADMIN_EMAIL || "admin@gmail.com").trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD || "Admin@123";
  await db.insert(schema.users).values({
    shopId,
    name: "Admin",
    email,
    passwordHash: await hashPassword(password),
    role: "admin",
  });
  console.log(`• users: created admin (${email} / ${password}) — change the password after first sign-in`);
}

async function seedSettings(db: Db["db"], shopId: number) {
  const inserted = await db
    .insert(schema.settings)
    .values({ shopId })
    .onConflictDoNothing()
    .returning({ shopId: schema.settings.shopId });
  console.log(inserted.length ? "• settings: created" : "• settings: already present, skipping");
}

async function seedMenu(db: Db["db"], shopId: number) {
  const [{ value: categoryCount }] = await db
    .select({ value: count() })
    .from(schema.menuCategories)
    .where(eq(schema.menuCategories.shopId, shopId));
  if (categoryCount > 0) {
    console.log("• menu: categories already present, skipping");
    return;
  }

  // variant lookup: "Item name|Variant name" -> variant id, plus category -> item names
  const variantIds = new Map<string, number>();
  const itemsByCategory = new Map<string, string[]>();
  const onlyVariantOf = new Map<string, string>();

  await db.transaction(async (tx) => {
    let categorySort = 0;

    for (const category of MENU_CATEGORIES) {
      const [cat] = await tx
        .insert(schema.menuCategories)
        .values({ shopId, name: capsName(category.name), sortOrder: categorySort++ })
        .returning({ id: schema.menuCategories.id });

      itemsByCategory.set(
        category.name,
        category.items.map((i) => i.name)
      );

      let itemSort = 0;
      for (const item of category.items) {
        const [row] = await tx
          .insert(schema.menuItems)
          .values({
            shopId,
            categoryId: cat.id,
            name: capsName(item.name),
            kind: "single",
            slug: slugify(item.name),
            description: item.description,
            sortOrder: itemSort++,
          })
          .returning({ id: schema.menuItems.id });

        let variantSort = 0;
        for (const variant of item.variants) {
          const [v] = await tx
            .insert(schema.menuItemVariants)
            .values({
              shopId,
              menuItemId: row.id,
              name: capsName(variant.name),
              price: variant.price,
              sortOrder: variantSort++,
            })
            .returning({ id: schema.menuItemVariants.id });
          variantIds.set(`${item.name}|${variant.name}`, v.id);
        }
        if (item.variants.length === 1) {
          onlyVariantOf.set(item.name, item.variants[0].name);
        }
      }
    }

    // Deals
    const [dealsCat] = await tx
      .insert(schema.menuCategories)
      .values({ shopId, name: capsName(DEALS_CATEGORY), sortOrder: categorySort++ })
      .returning({ id: schema.menuCategories.id });

    const resolveOptions = (options: SeedSlotOption[]): number[] => {
      const ids: number[] = [];
      for (const option of options) {
        if ("category" in option) {
          for (const itemName of itemsByCategory.get(option.category) ?? []) {
            const id = variantIds.get(`${itemName}|${option.variant}`);
            if (id) ids.push(id);
          }
        } else {
          const variantName = option.variant ?? onlyVariantOf.get(option.item);
          const id = variantName ? variantIds.get(`${option.item}|${variantName}`) : undefined;
          if (!id) {
            throw new Error(`Seed: cannot resolve deal option ${option.item} / ${variantName}`);
          }
          ids.push(id);
        }
      }
      if (ids.length === 0) throw new Error("Seed: deal slot resolved to no options");
      return ids;
    };

    let dealSort = 0;
    for (const deal of DEALS) {
      const [item] = await tx
        .insert(schema.menuItems)
        .values({
          shopId,
          categoryId: dealsCat.id,
          name: capsName(deal.name),
          kind: "deal",
          slug: slugify(deal.name),
          description: deal.description,
          sortOrder: dealSort++,
        })
        .returning({ id: schema.menuItems.id });

      const [variant] = await tx
        .insert(schema.menuItemVariants)
        .values({ shopId, menuItemId: item.id, name: DEFAULT_SIZE, price: deal.price })
        .returning({ id: schema.menuItemVariants.id });

      let slotSort = 0;
      for (const slot of deal.slots) {
        const [slotRow] = await tx
          .insert(schema.dealSlots)
          .values({
            shopId,
            dealVariantId: variant.id,
            label: capsName(slot.label),
            quantity: slot.quantity,
            sortOrder: slotSort++,
          })
          .returning({ id: schema.dealSlots.id });

        await tx.insert(schema.dealSlotOptions).values(
          resolveOptions(slot.options).map((variantId) => ({
            shopId,
            slotId: slotRow.id,
            variantId,
          }))
        );
      }
    }
  });

  console.log(
    `• menu: seeded ${MENU_CATEGORIES.length + 1} categories, ${variantIds.size} variants, ${DEALS.length} deals`
  );
}

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1e3) / 1e3;
const round6 = (n: number) => Math.round((n + Number.EPSILON) * 1e6) / 1e6;

/**
 * Inventory items with one pack each as opening stock. Inserts the item and its
 * `opening` ledger row directly (the seed cannot import server-only modules); the
 * cached quantity and average cost are exactly what applyMovement would set for a
 * new item. Only fills an empty inventory, so reruns are safe on a shop that is trading.
 */
async function seedInventory(db: Db["db"], shopId: number) {
  const admin = await db.query.users.findFirst({
    where: and(eq(schema.users.shopId, shopId), eq(schema.users.role, "admin")),
    columns: { id: true },
  });
  if (!admin) throw new Error("Seed: admin user must exist before inventory");

  // Only into an empty stockroom, like the menu above. Matching item by item put starter items
  // the shop had since renamed or deleted back on the shelf, with stock nobody has.
  const [{ value: itemCount }] = await db
    .select({ value: count() })
    .from(schema.inventoryItems)
    .where(eq(schema.inventoryItems.shopId, shopId));
  if (itemCount > 0) {
    console.log("• inventory: items already present, skipping");
    return;
  }

  await db.transaction(async (tx) => {
    for (const row of INVENTORY_ITEMS) {
      const packSizeBase = round3(toBaseQty(row.packSize, row.displayUnit, row.baseUnit));
      const unitCost = round6(row.packPrice / packSizeBase);

      const [item] = await tx
        .insert(schema.inventoryItems)
        .values({
          shopId,
          name: capsName(row.name),
          baseUnit: row.baseUnit,
          displayUnit: row.displayUnit,
          packSize: packSizeBase,
          packLabel: row.packLabel,
          currentQty: packSizeBase,
          avgCost: unitCost,
        })
        .returning({ id: schema.inventoryItems.id });

      await tx.insert(schema.stockMovements).values({
        shopId,
        inventoryItemId: item.id,
        type: "opening",
        quantityDelta: packSizeBase,
        unitCost,
        referenceType: "manual",
        note: `Opening stock (seed) — 1 ${row.packLabel} @ Rs ${row.packPrice}`,
        createdBy: admin.id,
      });
    }
  });

  console.log(`• inventory: seeded ${INVENTORY_ITEMS.length} items with opening stock`);
}

const baseUnitOf = (unit: DisplayUnit): BaseUnit => (unit === "kg" || unit === "g" ? "g" : unit === "L" || unit === "ml" ? "ml" : "pcs");

/**
 * The common product list, only while it is empty: after that it is the super admin's, and a
 * product they hid or renamed must not come back. Items shops already have under exactly the
 * same name and unit are matched to it; nothing else about those items changes.
 */
async function seedCatalog(db: Db["db"]) {
  const [{ value: products }] = await db.select({ value: count() }).from(schema.catalogProducts);
  if (products > 0) {
    console.log("• product list: already present, skipping");
    return;
  }
  const linked = await db.transaction(async (tx) => {
    await tx.insert(schema.catalogProducts).values(
      CATALOG_PRODUCTS.map((p) => {
        const baseUnit = baseUnitOf(p.unit);
        return {
          name: capsName(p.name),
          brand: p.brand ?? null,
          category: p.category,
          baseUnit,
          displayUnit: p.unit,
          packSize: p.packSize === undefined ? null : round3(toBaseQty(p.packSize, p.unit, baseUnit)),
          packLabel: p.packLabel ?? null,
        };
      })
    );
    return tx
      .update(schema.inventoryItems)
      .set({ catalogProductId: schema.catalogProducts.id })
      .from(schema.catalogProducts)
      .where(
        and(
          isNull(schema.inventoryItems.catalogProductId),
          eq(schema.inventoryItems.name, schema.catalogProducts.name),
          eq(schema.inventoryItems.baseUnit, schema.catalogProducts.baseUnit)
        )
      )
      .returning({ id: schema.inventoryItems.id });
  });
  console.log(`• product list: added ${CATALOG_PRODUCTS.length} products, matched ${linked.length} items shops already had`);
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set. Add it to .env.local (see .env.example).");
  }

  const { pool, db } = createDb(url);
  try {
    const shopId = await seedShop(db);
    await seedSuperAdmin(db);
    await seedAdmin(db, shopId);
    await seedSettings(db, shopId);
    await seedMenu(db, shopId);
    await seedInventory(db, shopId);
    await seedCatalog(db);

    const [settingsRow] = await db
      .select({ shopName: schema.settings.shopName })
      .from(schema.settings)
      .where(eq(schema.settings.shopId, shopId));
    console.log(`Done. Shop: ${settingsRow?.shopName ?? "?"}`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
