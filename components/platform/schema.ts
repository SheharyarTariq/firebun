import * as yup from "yup";
import { passwordRule } from "@/components/auth/schema";
import type { ProductCategory } from "@/db/schema/catalog";
import type { BaseUnit, DisplayUnit } from "@/utils/helper";
import { PRODUCT_CATEGORY_OPTIONS } from "@/utils/products";

const nameRule = yup.string().trim().required("Name is required").max(60, "Keep it under 60 characters");
const emailRule = yup.string().trim().required("Email is required").email("Enter a valid email address");

export interface CreateShopFormInput {
  shopName: string;
  phone: string;
  city: string;
  area: string;
  adminName: string;
  adminEmail: string;
  adminPassword: string;
}

export const createShopSchema = yup.object({
  shopName: yup.string().trim().required("Shop name is required").max(60, "Keep it under 60 characters"),
  phone: yup.string().trim().max(30, "Keep it under 30 characters"),
  city: yup.string().trim().max(40, "Keep it under 40 characters"),
  area: yup.string().trim().max(60, "Keep it under 60 characters"),
  adminName: nameRule,
  adminEmail: emailRule,
  adminPassword: passwordRule,
});

export interface ShopAdminFormInput {
  name: string;
  email: string;
  password: string;
}

export const shopAdminSchema = yup.object({
  name: nameRule,
  email: emailRule,
  password: passwordRule,
});

// ---------------------------------------------------------------------------
// The common product list
// ---------------------------------------------------------------------------

export interface ProductFormInput {
  name: string;
  brand: string | null;
  category: ProductCategory;
  baseUnit: BaseUnit;
  displayUnit: DisplayUnit;
  /** Base units; null when it is not sold in packs. */
  packSize: number | null;
  packLabel: string | null;
  isActive?: boolean;
}

const baseUnitRule = yup.string().oneOf(["g", "ml", "pcs"], "Pick a unit").required("Pick a unit");

export const productSchema = yup.object({
  name: yup.string().trim().required("Name is required").max(80, "Keep it under 80 characters"),
  brand: yup.string().trim().max(40, "Keep it under 40 characters").nullable().notRequired(),
  category: yup.string().oneOf(PRODUCT_CATEGORY_OPTIONS.map((c) => c.value), "Pick a shelf").required("Pick a shelf"),
  baseUnit: baseUnitRule,
  displayUnit: yup.string().oneOf(["kg", "g", "L", "ml", "pcs"], "Pick a unit").required("Pick a unit"),
  packSize: yup.number().typeError("Enter a number").positive("Must be more than 0").nullable().notRequired(),
  packLabel: yup.string().trim().max(30, "Keep it under 30 characters").nullable().notRequired(),
  isActive: yup.boolean().notRequired(),
});

/** Items shops typed, by name and unit. */
export const itemGroupSchema = yup.object({
  name: yup.string().trim().required().max(80),
  baseUnit: baseUnitRule,
});
