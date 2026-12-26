"use client";

import { useEffect, useState } from "react";

/** Keep actions locked during navigation, but unlock a page restored by Back or Forward. */
export function useNavigationBusy() {
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    function restore(event: PageTransitionEvent) {
      if (event.persisted) setBusy(false);
    }
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  return [busy, setBusy] as const;
}
