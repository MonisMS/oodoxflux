"use client";
import { usePathname, useSearchParams } from "next/navigation";

/** The open tab, kept in the address, so a refresh, the back button and a shared link all open the same one. */
export function useUrlTab<V extends string>(key: string, allowed: readonly V[], fallback: V) {
  const params = useSearchParams();
  const path = usePathname();
  const asked = params.get(key) as V;
  const tab = allowed.includes(asked) ? asked : fallback;
  const open = (next: V) => {
    const query = new URLSearchParams(params);
    if (next === fallback) query.delete(key);
    else query.set(key, next);
    window.history.replaceState(null, "", query.size ? `${path}?${query}` : path);
  };
  return [tab, open] as const;
}
