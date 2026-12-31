"use client";

import { Check } from "lucide-react";
import { cn } from "@/utils/cn";

/** The box alone, for a row that is itself the button. */
export function CheckMark({ checked, className }: { checked: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 transition-colors",
        checked ? "border-ink bg-ink text-ink-foreground" : "border-muted bg-surface",
        className
      )}
    >
      {checked && <Check className="h-4 w-4" />}
    </span>
  );
}

interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  "aria-label": string;
  className?: string;
}

/** A tick box on its own, with a full 44px target around it. */
export default function Checkbox({ checked, onChange, className, "aria-label": ariaLabel }: CheckboxProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-field active:bg-surface-2", className)}
    >
      <CheckMark checked={checked} />
    </button>
  );
}
