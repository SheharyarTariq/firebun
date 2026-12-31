"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { createShopAction } from "@/app/platform/actions";
import Button from "@/components/common/Button";
import Card from "@/components/common/Card";
import CityInput from "@/components/common/CityInput";
import Input from "@/components/common/Input";
import SectionHeading from "@/components/common/SectionHeading";
import { callAction } from "@/utils/call-action";
import { routes } from "@/utils/routes";
import { validateAndSetErrors } from "@/utils/validation";
import { createShopSchema, type CreateShopFormInput } from "../schema";

const EMPTY: CreateShopFormInput = { shopName: "", phone: "", city: "", area: "", adminName: "", adminEmail: "", adminPassword: "" };

/**
 * A new shop and its first admin. The shop starts empty; its admin signs in on the normal
 * sign-in page with this email and sets up the menu, stock and staff themselves.
 */
export default function ShopForm() {
  const router = useRouter();
  const [values, setValues] = useState<CreateShopFormInput>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isPending, startTransition] = useTransition();

  const field = (key: keyof CreateShopFormInput) => ({
    value: values[key],
    error: errors[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      setValues((prev) => ({ ...prev, [key]: e.target.value }));
      if (errors[key]) setErrors((prev) => ({ ...prev, [key]: "" }));
    },
  });

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!(await validateAndSetErrors(createShopSchema, values, setErrors))) return;
    startTransition(async () => {
      const result = await callAction(createShopAction(values));
      if (!result.ok) {
        if (result.fieldErrors) setErrors(result.fieldErrors);
        toast.error(result.error);
        return;
      }
      toast.success(`${values.shopName.trim()} created — ${values.adminEmail.trim().toLowerCase()} can sign in now`);
      router.push(routes.ui.platformShop(result.data.id));
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 lg:max-w-md" noValidate>
      <Card className="space-y-4">
        <SectionHeading>Shop</SectionHeading>
        <Input label="Shop name" placeholder="e.g. Burger Point" autoCapitalize="words" autoComplete="off" data-autofocus="true" {...field("shopName")} hint="Printed on its bills; the shop's admin can change it later." />
        <Input label="Phone (optional)" type="tel" inputMode="tel" autoComplete="off" placeholder="0300 1234567" {...field("phone")} />
        <div className="grid grid-cols-2 items-start gap-3">
          <CityInput label="City (optional)" {...field("city")} />
          <Input label="Area (optional)" caps autoComplete="off" {...field("area")} />
        </div>
      </Card>

      <Card className="space-y-4">
        <SectionHeading>First admin</SectionHeading>
        <Input label="Name" placeholder="e.g. Ahmed" autoCapitalize="words" autoComplete="off" {...field("adminName")} />
        <Input label="Email" type="email" inputMode="email" autoCapitalize="none" autoComplete="off" placeholder="owner@example.com" {...field("adminEmail")} hint="Their sign-in. Emails are unique across all shops." />
        <Input label="Password" type="text" autoCapitalize="none" autoComplete="off" placeholder="At least 8 characters" {...field("adminPassword")} hint="Shown in plain text so you can pass it on. They can change it from More." />
      </Card>

      <Button type="submit" size="lg" className="w-full" isLoading={isPending}>
        Create shop
      </Button>
    </form>
  );
}
