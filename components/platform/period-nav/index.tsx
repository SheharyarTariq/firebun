"use client";

import { usePathname, useRouter } from "next/navigation";
import PeriodPicker from "@/components/common/PeriodPicker";
import { periodSearch, type DateRange, type PeriodPreset } from "@/utils/helper";

interface PeriodNavProps {
  preset: PeriodPreset;
  range: DateRange;
  today: string;
}

/** The period chips for the platform screens; the period lives in the URL like Finance's. */
export default function PeriodNav({ preset, range, today }: PeriodNavProps) {
  const router = useRouter();
  const pathname = usePathname();
  return (
    <PeriodPicker
      key={preset}
      preset={preset}
      range={range}
      today={today}
      onChange={(next) => router.push(`${pathname}${periodSearch(next.preset, next.range ?? range)}`)}
    />
  );
}
