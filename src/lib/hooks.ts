import { useEffect, useState, useSyncExternalStore } from "react";
import { listen } from "./bridge";

/** Subscribes to a .NET event for the component's lifetime. */
export function useEvent<T>(event: string, cb: (payload: T) => void, deps: unknown[] = []) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => listen<T>(event, cb), deps);
}

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
  );
}

/** Latest value of an event, seeded by an initial fetch. */
export function useLive<T>(event: string, load: () => Promise<T>): T | null {
  const [v, setV] = useState<T | null>(null);
  useEffect(() => {
    load().then(setV, () => {});
    const off1 = listen<T>(event, setV);
    const off2 = listen("__connected", () => load().then(setV, () => {}));
    return () => {
      off1();
      off2();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event]);
  return v;
}

export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);

export function allTasks<T extends { tasks: U[] }, U>(milestones: T[]): U[] {
  return milestones.flatMap((m) => m.tasks);
}
