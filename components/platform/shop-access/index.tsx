"use client";

import { useState, useTransition } from "react";
import { KeyRound, Plus, ShieldOff, ShieldCheck, UserRoundCheck, UserRoundX } from "lucide-react";
import toast from "react-hot-toast";
import {
  addShopAdminAction,
  resetShopAdminPasswordAction,
  setShopAdminActiveAction,
  setShopStatusAction,
} from "@/app/platform/actions";
import Badge from "@/components/common/Badge";
import BottomSheet from "@/components/common/BottomSheet";
import Button from "@/components/common/Button";
import Card from "@/components/common/Card";
import ConfirmSheet from "@/components/common/ConfirmSheet";
import Input from "@/components/common/Input";
import ListRow from "@/components/common/ListRow";
import SectionHeading from "@/components/common/SectionHeading";
import { resetPasswordSchema } from "@/components/users/schema";
import type { ShopStatus } from "@/db/schema/shops";
import { callAction } from "@/utils/call-action";
import { cn } from "@/utils/cn";
import { validateAndSetErrors } from "@/utils/validation";
import { shopAdminSchema, type ShopAdminFormInput } from "../schema";

export interface ShopAdmin {
  id: number;
  name: string;
  email: string;
  isActive: boolean;
}

interface ShopAccessProps {
  shopId: number;
  shopName: string;
  status: ShopStatus;
  admins: ShopAdmin[];
  staffCount: number;
}

/**
 * Who can get into a shop: its admins (the platform adds them, resets their passwords and
 * deactivates them) and whether the shop is open at all. Staff are the shop admins' business.
 */
export default function ShopAccess({ shopId, shopName, status, admins, staffCount }: ShopAccessProps) {
  const [adding, setAdding] = useState(0);
  const [selected, setSelected] = useState<ShopAdmin | null>(null);
  const [confirmStatus, setConfirmStatus] = useState(false);
  const [isPending, startTransition] = useTransition();
  const pending = status === "pending";
  /** Nobody can sign in: suspended, or registered and not approved yet. */
  const suspended = status !== "active";
  const openLabel = pending ? "Approve" : "Reactivate";

  const toggleStatus = () => {
    startTransition(async () => {
      const result = await callAction(setShopStatusAction(shopId, suspended ? "active" : "suspended"));
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(pending ? `${shopName} can sign in now` : suspended ? `${shopName} is open again` : `${shopName} suspended`);
      setConfirmStatus(false);
    });
  };

  return (
    <>
      <section className="space-y-2">
        <SectionHeading className="px-1">Admins</SectionHeading>
        <Card className="divide-y divide-border p-0">
          {admins.map((admin) => (
            <ListRow key={admin.id} onClick={() => setSelected(admin)} trailing="chevron">
              <div className="min-w-0 flex-1">
                <p className={cn("truncate font-medium", !admin.isActive && "text-muted")}>{admin.name}</p>
                <p className="truncate text-xs text-muted">{admin.email}</p>
              </div>
              {!admin.isActive && <Badge variant="neutral">Deactivated</Badge>}
            </ListRow>
          ))}
          <ListRow onClick={() => setAdding((n) => n + 1)}>
            <Plus className="h-5 w-5 shrink-0 text-muted" />
            <span className="flex-1 font-medium">Add admin</span>
          </ListRow>
        </Card>
        <p className="px-1 text-xs text-muted">
          {staffCount} active staff account{staffCount === 1 ? "" : "s"}. The shop&apos;s admins manage staff from their own Staff accounts screen.
        </p>
      </section>

      <section className="space-y-2">
        <SectionHeading className="px-1">Shop access</SectionHeading>
        <Card className="space-y-3">
          <p className="text-sm text-muted">
            {pending
              ? "Waiting for approval: it registered itself and cannot sign in yet. To turn it down, use Reject on the Shops screen."
              : suspended
              ? "Suspended: nobody from this shop can sign in. Its menu, stock, orders and figures are kept as they were."
              : "Open: its admins and staff can sign in and use the app."}
          </p>
          <Button
            variant={suspended ? "primary" : "outline"}
            className={cn("w-full lg:max-w-md", !suspended && "text-danger")}
            startIcon={suspended ? <ShieldCheck className="h-4 w-4" /> : <ShieldOff className="h-4 w-4" />}
            onClick={() => setConfirmStatus(true)}
          >
            {suspended ? `${openLabel} shop` : "Suspend shop"}
          </Button>
        </Card>
      </section>

      <ConfirmSheet
        open={confirmStatus}
        onOpenChange={setConfirmStatus}
        title={suspended ? `${openLabel} ${shopName}?` : `Suspend ${shopName}?`}
        description={
          pending
            ? "Its admin can sign in with the email and password they registered with."
            : suspended
            ? "Its people can sign in again with their existing passwords."
            : "Everyone in this shop is signed out on their next tap and cannot sign in until you reactivate it. Nothing is deleted."
        }
        confirmLabel={suspended ? openLabel : "Suspend"}
        destructive={!suspended}
        isLoading={isPending}
        onConfirm={toggleStatus}
      />

      {adding > 0 && <AddAdminSheet key={adding} shopId={shopId} shopName={shopName} onClose={() => setAdding(0)} />}
      {selected && <AdminSheet key={selected.id} shopId={shopId} admin={selected} onClose={() => setSelected(null)} />}
    </>
  );
}

function AddAdminSheet({ shopId, shopName, onClose }: { shopId: number; shopName: string; onClose: () => void }) {
  const [values, setValues] = useState<ShopAdminFormInput>({ name: "", email: "", password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isPending, startTransition] = useTransition();

  const field = (key: keyof ShopAdminFormInput) => ({
    value: values[key],
    error: errors[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      setValues((prev) => ({ ...prev, [key]: e.target.value }));
      if (errors[key]) setErrors((prev) => ({ ...prev, [key]: "" }));
    },
  });

  const handleSubmit = async () => {
    if (!(await validateAndSetErrors(shopAdminSchema, values, setErrors))) return;
    startTransition(async () => {
      const result = await callAction(addShopAdminAction(shopId, values));
      if (!result.ok) {
        if (result.fieldErrors) setErrors(result.fieldErrors);
        toast.error(result.error);
        return;
      }
      toast.success(`${values.name.trim()} can now sign in to ${shopName}`);
      onClose();
    });
  };

  return (
    <BottomSheet
      open
      onOpenChange={(open) => !open && onClose()}
      onSubmit={handleSubmit}
      title="Add admin"
      description={`A full admin of ${shopName}: menu, stock, finance and staff.`}
      footer={
        <Button size="lg" className="w-full" isLoading={isPending} type="submit">
          Create admin
        </Button>
      }
    >
      <div className="space-y-4">
        <Input label="Name" autoCapitalize="words" autoComplete="off" data-autofocus="true" {...field("name")} />
        <Input label="Email" type="email" inputMode="email" autoCapitalize="none" autoComplete="off" {...field("email")} />
        <Input
          label="Password"
          type="text"
          autoCapitalize="none"
          autoComplete="off"
          placeholder="At least 8 characters"
          hint="Shown in plain text so you can pass it on."
          {...field("password")}
        />
      </div>
    </BottomSheet>
  );
}

type AdminStep = "menu" | "reset" | "confirm-active";

function AdminSheet({ shopId, admin, onClose }: { shopId: number; admin: ShopAdmin; onClose: () => void }) {
  const [step, setStep] = useState<AdminStep>("menu");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isPending, startTransition] = useTransition();
  /** Dismissing a sub-step returns to the menu; dismissing the menu closes everything. */
  const backOrClose = (open: boolean) => {
    if (open) return;
    if (step === "menu") onClose();
    else setStep("menu");
  };

  const handleReset = async () => {
    if (!(await validateAndSetErrors(resetPasswordSchema, { password }, setErrors))) return;
    startTransition(async () => {
      const result = await callAction(resetShopAdminPasswordAction(shopId, admin.id, { password }));
      if (!result.ok) {
        if (result.fieldErrors) setErrors(result.fieldErrors);
        toast.error(result.error);
        return;
      }
      toast.success(`Password updated for ${admin.name}`);
      onClose();
    });
  };

  const handleActive = () => {
    startTransition(async () => {
      const result = await callAction(setShopAdminActiveAction(shopId, admin.id, !admin.isActive));
      if (!result.ok) {
        toast.error(result.error);
        setStep("menu");
        return;
      }
      toast.success(admin.isActive ? `${admin.name} deactivated` : `${admin.name} reactivated`);
      onClose();
    });
  };

  return (
    <>
      <BottomSheet open={step === "menu"} onOpenChange={backOrClose} title={admin.name} description={admin.email}>
        <div className="space-y-2">
          <Button
            variant="outline"
            size="lg"
            className="w-full justify-start"
            startIcon={<KeyRound className="h-5 w-5 text-muted" />}
            onClick={() => setStep("reset")}
          >
            Reset password
          </Button>
          <Button
            variant={admin.isActive ? "outline" : "primary"}
            size="lg"
            className="w-full justify-start"
            startIcon={admin.isActive ? <UserRoundX className="h-5 w-5 text-danger" /> : <UserRoundCheck className="h-5 w-5" />}
            onClick={() => setStep("confirm-active")}
          >
            {admin.isActive ? "Deactivate admin" : "Reactivate admin"}
          </Button>
        </div>
      </BottomSheet>

      <BottomSheet
        open={step === "reset"}
        onOpenChange={backOrClose}
        onSubmit={handleReset}
        title={`Reset password — ${admin.name}`}
        description="They will be signed out on their other devices."
        footer={
          <Button size="lg" className="w-full" isLoading={isPending} type="submit">
            Save
          </Button>
        }
      >
        <Input
          label="New password"
          type="text"
          autoComplete="off"
          autoCapitalize="none"
          placeholder="At least 8 characters"
          data-autofocus="true"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (errors.password) setErrors({});
          }}
          error={errors.password}
        />
      </BottomSheet>

      <ConfirmSheet
        open={step === "confirm-active"}
        onOpenChange={backOrClose}
        title={admin.isActive ? `Deactivate ${admin.name}?` : `Reactivate ${admin.name}?`}
        description={
          admin.isActive
            ? "They are signed out at once and cannot sign in again until reactivated. A shop keeps at least one active admin — to close the shop, suspend it instead."
            : "They can sign in again with their existing password."
        }
        confirmLabel={admin.isActive ? "Deactivate" : "Reactivate"}
        destructive={admin.isActive}
        isLoading={isPending}
        onConfirm={handleActive}
      />
    </>
  );
}
