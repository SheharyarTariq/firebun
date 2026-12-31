import * as yup from "yup";
import { isPhoneLike } from "@/utils/helper";

export const signInSchema = yup.object({
  email: yup
    .string()
    .trim()
    .required("Email is required")
    .email("Enter a valid email address"),
  password: yup.string().required("Password is required"),
});

/** Shared by admin-created accounts and password resets. */
export const passwordRule = yup
  .string()
  .required("Password is required")
  .min(8, "Password must be at least 8 characters");

export interface RegisterFormInput {
  shopName: string;
  city: string;
  area: string;
  phone: string;
  adminName: string;
  adminEmail: string;
  adminPassword: string;
  /** Hidden from people; anything in it means a script filled the form. */
  website: string;
}

export const registerSchema = yup.object({
  shopName: yup.string().trim().required("Shop name is required").max(60, "Keep it under 60 characters"),
  city: yup.string().trim().required("City is required").max(40, "Keep it under 40 characters"),
  area: yup.string().trim().required("Area is required").max(60, "Keep it under 60 characters"),
  phone: yup
    .string()
    .trim()
    .required("Phone is required")
    .max(30, "Keep it under 30 characters")
    .test("phone", "Enter a valid phone number", (value) => !value || isPhoneLike(value)),
  adminName: yup.string().trim().required("Your name is required").max(60, "Keep it under 60 characters"),
  adminEmail: yup.string().trim().required("Email is required").email("Enter a valid email address").max(120, "Keep it under 120 characters"),
  adminPassword: passwordRule.max(100, "Keep it under 100 characters"),
});
