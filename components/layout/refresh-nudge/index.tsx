"use client";

import { useEffect, useReducer } from "react";
import { onRefreshNudge } from "@/utils/refresh-nudge";

/** Renders nothing, on request, so a stuck refresh carries on (see `utils/refresh-nudge`). */
export default function RefreshNudge() {
  const [, nudge] = useReducer((n: number) => n + 1, 0);
  useEffect(() => onRefreshNudge(nudge), []);
  return null;
}
