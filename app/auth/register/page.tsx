import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import Register from "@/components/auth/register";
import { config } from "@/config";
import { routes } from "@/utils/routes";

export const metadata: Metadata = { title: "Register your shop" };

export default function RegisterPage() {
  return (
    <main className="flex min-h-dvh flex-col bg-ink text-ink-foreground">
      <div className="flex flex-col items-center gap-3 px-6 pb-6 pt-safe text-center">
        <Image src="/assets/icon-192.png" alt="" width={56} height={56} priority className="mt-6 rounded-2xl shadow-lg" />
        <div>
          <h1 className="text-title">Register your shop</h1>
          <p className="text-sm text-ink-muted">{config.appName} · Counter, stock and finance on your phone</p>
        </div>
      </div>
      <section className="flex-1 rounded-t-[28px] bg-surface px-5 pt-7 text-foreground pb-safe">
        <div className="relative mx-auto w-full max-w-sm pb-8">
          <Register />
          <p className="mt-4 text-center text-sm text-muted">
            Already registered?{" "}
            <Link href={routes.ui.signIn} className="inline-flex min-h-11 items-center font-semibold text-foreground underline">
              Sign in
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
