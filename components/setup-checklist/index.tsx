import { CircleCheck, Circle } from "lucide-react";
import Card from "@/components/common/Card";
import ListRow from "@/components/common/ListRow";
import type { SetupProgress } from "@/server/setup/queries";
import { cn } from "@/utils/cn";
import { routes } from "@/utils/routes";

/** What a new shop does first, in order. Shown to its admins until its first order. */
export default function SetupChecklist({ progress }: { progress: SetupProgress }) {
  const steps = [
    { href: progress.hasStock ? routes.ui.inventory : routes.ui.inventoryAdd, title: "Choose what you buy", detail: "Tick your ingredients and packaging", done: progress.hasStock },
    { href: routes.ui.menu, title: "Add your menu", detail: "Items, prices and what goes in them", done: progress.hasMenu },
    { href: routes.ui.users, title: "Add your staff", detail: "Each person gets their own sign-in", done: progress.hasStaff },
    // The printer is each phone's own choice, so there is no "done" to know here.
    { href: routes.ui.printer, title: "Set up the printer", detail: "On every phone that prints bills", done: false },
  ];
  return (
    <Card className="p-0">
      <div className="px-4 pb-2 pt-4">
        <h2 className="font-semibold">Get your shop ready</h2>
        <p className="text-sm text-muted">Four short steps. You can do them in any order.</p>
      </div>
      <div className="divide-y divide-border">
        {steps.map((step) => (
          <ListRow key={step.title} href={step.href} trailing="chevron">
            {step.done ? <CircleCheck aria-label="Done" className="h-5 w-5 shrink-0 text-success" /> : <Circle aria-hidden className="h-5 w-5 shrink-0 text-muted" />}
            <span className="min-w-0 flex-1">
              <span className={cn("block font-medium", step.done && "text-muted")}>{step.title}</span>
              <span className="block truncate text-label text-muted">{step.detail}</span>
            </span>
          </ListRow>
        ))}
      </div>
    </Card>
  );
}
