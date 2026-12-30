"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Mantiene al día las pantallas de resultados sin recargar a mano: pide los
 * datos cada pocos segundos mientras la pestaña está a la vista, y al volver a ella.
 */
export function LiveRefresh({ seconds = 20 }: { seconds?: number }) {
  const router = useRouter();

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = setInterval(refresh, seconds * 1000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router, seconds]);

  return null;
}
