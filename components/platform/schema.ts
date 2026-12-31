import * as yup from "yup";
import { passwordRule } from "@/components/auth/schema";

const nameRule = yup.string().trim().required("Name is required").max(60, "Keep it under 60 characters");
const emailRule = yup.string().trim().required("Email is required").email("Enter a valid email address");

export interface CreateShopFormInput {
  shopName: string;
  phone: string;
  adminName: string;
  adminEmail: string;
  adminPassword: string;
}

export const createShopSchema = yup.object({
  shopName: yup.string().trim().required("Shop name is required").max(60, "Keep it under 60 characters"),
  phone: yup.string().trim().max(30, "Keep it under 30 characters"),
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
