/**
 * React 19.2 / Next 16.2 can park the refresh that follows a Server Action: the new screen
 * waits for a piece of the server's answer, the wake-up is missed, and the old list stays up
 * until something else on the page renders (seen on /platform: a toast going away 3 seconds
 * later). Any update anywhere in the app wakes it, so `callAction` asks for an empty one a few
 * times; `components/layout/refresh-nudge` in the root layout is what renders it.
 */
const DELAYS_MS = [80, 250, 800, 2000];

const listeners = new Set<() => void>();

export function onRefreshNudge(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function nudgeRefresh(): void {
  for (const delay of DELAYS_MS) setTimeout(() => listeners.forEach((listener) => listener()), delay);
}
