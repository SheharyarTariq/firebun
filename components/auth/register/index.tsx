"use client";

import { useState, useTransition } from "react";
import { CircleCheck, Eye, EyeOff } from "lucide-react";
import { registerShopAction } from "@/app/auth/register/actions";
import Banner from "@/components/common/Banner";
import Button from "@/components/common/Button";
import CityInput from "@/components/common/CityInput";
import Input from "@/components/common/Input";
import LinkButton from "@/components/common/LinkButton";
import { callAction } from "@/utils/call-action";
import { routes } from "@/utils/routes";
import { validateAndSetErrors } from "@/utils/validation";
import { registerSchema, type RegisterFormInput } from "../schema";

const EMPTY: RegisterFormInput = {
  shopName: "",
  city: "",
  area: "",
  phone: "",
  adminName: "",
  adminEmail: "",
  adminPassword: "",
  website: "",
};

/** A shop signing itself up. It cannot be used until the super admin approves it. */
export default function Register() {
  const [values, setValues] = useState<RegisterFormInput>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [done, setDone] = useState(false);
  const [isPending, startTransition] = useTransition();

  const field = (key: keyof RegisterFormInput) => ({
    value: values[key],
    error: errors[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      setValues((prev) => ({ ...prev, [key]: e.target.value }));
      setFailure("");
      if (errors[key]) setErrors((prev) => ({ ...prev, [key]: "" }));
    },
  });

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!(await validateAndSetErrors(registerSchema, values, setErrors))) return;
    startTransition(async () => {
      const result = await callAction(registerShopAction(values));
      if (!result.ok) {
        if (result.fieldErrors) setErrors(result.fieldErrors);
        setFailure(result.error);
        return;
      }
      setDone(true);
    });
  };

  if (done) {
    return (
      <div className="space-y-4 py-6 text-center" role="status">
        <CircleCheck aria-hidden className="mx-auto h-12 w-12 text-success" />
        <h2 className="text-xl font-semibold">{values.shopName.trim()} is registered</h2>
        <p className="text-sm text-muted">
          It is waiting for approval. Once it is approved, sign in with {values.adminEmail.trim().toLowerCase()} and the password you chose.
        </p>
        <LinkButton href={routes.ui.signIn} variant="outline" size="lg" className="w-full">
          Back to sign in
        </LinkButton>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      <Input label="Shop name" placeholder="e.g. Burger Point" autoComplete="organization" autoCapitalize="words" {...field("shopName")} />
      <div className="grid grid-cols-2 items-start gap-3">
        <CityInput placeholder="LAHORE" {...field("city")} />
        <Input label="Area" caps placeholder="JOHAR TOWN" autoComplete="off" {...field("area")} />
      </div>
      <Input label="Shop phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="0300 1234567" {...field("phone")} />
      <Input label="Your name" placeholder="e.g. Ahmed" autoComplete="name" autoCapitalize="words" {...field("adminName")} />
      <Input
        label="Email"
        type="email"
        inputMode="email"
        autoComplete="email"
        autoCapitalize="none"
        autoCorrect="off"
        placeholder="you@example.com"
        hint="You will sign in with this."
        {...field("adminEmail")}
      />
      <Input
        label="Password"
        type={showPassword ? "text" : "password"}
        autoComplete="new-password"
        placeholder="At least 8 characters"
        endIcon={
          <Button
            variant="ghost"
            size="icon"
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            onClick={() => setShowPassword((v) => !v)}
            className="-mr-3 rounded-full text-muted"
          >
            {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
          </Button>
        }
        {...field("adminPassword")}
      />
      {/* A trap: people never see it, scripts fill in every field they find. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <Input label="Leave this empty" tabIndex={-1} autoComplete="off" name="website" value={values.website} onChange={field("website").onChange} />
      </div>

      {failure && (
        <Banner tone="danger" role="alert">
          {failure}
        </Banner>
      )}
      <Button type="submit" size="lg" isLoading={isPending} className="w-full">
        Register shop
      </Button>
    </form>
  );
}
