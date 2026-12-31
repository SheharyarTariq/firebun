"use client";

import { useState, useTransition } from "react";
import { MessageCircle, Phone } from "lucide-react";
import toast from "react-hot-toast";
import { rejectShopAction, setShopStatusAction } from "@/app/platform/actions";
import Badge from "@/components/common/Badge";
import Button from "@/components/common/Button";
import Card from "@/components/common/Card";
import ConfirmSheet from "@/components/common/ConfirmSheet";
import SectionHeading from "@/components/common/SectionHeading";
import type { WaitingShop } from "@/server/platform/queries";
import { callAction } from "@/utils/call-action";
import { formatDateTime, formatPhone } from "@/utils/helper";
import { whatsappLink } from "@/utils/whatsapp";

/** Shops that registered themselves. Until a yes, nobody from them can sign in. */
export default function WaitingShops({ shops }: { shops: WaitingShop[] }) {
  const [rejecting, setRejecting] = useState<WaitingShop | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [isPending, startTransition] = useTransition();
  if (shops.length === 0) return null;

  const approve = (shop: WaitingShop) => {
    setBusyId(shop.id);
    startTransition(async () => {
      const result = await callAction(setShopStatusAction(shop.id, "active"));
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`${shop.name} can sign in now`);
    });
  };

  const reject = () => {
    if (!rejecting) return;
    startTransition(async () => {
      const result = await callAction(rejectShopAction(rejecting.id));
      setRejecting(null);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`${rejecting.name} rejected`);
    });
  };

  return (
    <section className="space-y-2">
      <SectionHeading className="flex items-center gap-2 px-1">
        Waiting for approval <Badge variant="warning">{shops.length}</Badge>
      </SectionHeading>
      <Card className="divide-y divide-border p-0">
        {shops.map((shop) => (
          <div key={shop.id} className="space-y-3 p-4">
            <div className="min-w-0">
              <p className="truncate font-semibold">{shop.name}</p>
              <p className="truncate text-sm text-muted">{[shop.area, shop.city].filter(Boolean).join(", ") || "No area given"}</p>
              <p className="truncate text-label text-muted">
                {shop.adminName} · {shop.adminEmail}
              </p>
              <p className="text-label text-muted">Registered {formatDateTime(shop.createdAt)}</p>
              {shop.phone && (
                <p className="flex flex-wrap gap-x-5 text-sm font-medium">
                  <a href={`tel:${shop.phone}`} className="inline-flex min-h-11 items-center gap-1.5 underline">
                    <Phone className="h-4 w-4" /> {formatPhone(shop.phone)}
                  </a>
                  <a href={whatsappLink("", shop.phone)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 underline">
                    <MessageCircle className="h-4 w-4" /> WhatsApp
                  </a>
                </p>
              )}
            </div>
            <div className="flex gap-2 lg:max-w-md">
              <Button variant="outline" className="flex-1 text-danger" disabled={isPending} onClick={() => setRejecting(shop)}>
                Reject
              </Button>
              <Button className="flex-1" isLoading={isPending && busyId === shop.id} disabled={isPending} onClick={() => approve(shop)}>
                Approve
              </Button>
            </div>
          </div>
        ))}
      </Card>
      <ConfirmSheet
        open={rejecting !== null}
        onOpenChange={(open) => !open && setRejecting(null)}
        title={`Reject ${rejecting?.name ?? ""}?`}
        description="Its registration is deleted. They can register again with the same email."
        confirmLabel="Reject"
        destructive
        isLoading={isPending}
        onConfirm={reject}
      />
    </section>
  );
}
