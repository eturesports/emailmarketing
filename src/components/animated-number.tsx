"use client";

import NumberFlow from "@number-flow/react";
import { useEffect, useState } from "react";

/**
 * Una cifra que rueda hasta su valor (Number Flow, de la biblioteca de Details).
 *
 * El servidor pinta ya el valor real, para que sin JavaScript se lea bien. Al
 * montarse arranca un poco por debajo y sube; después, cada cambio (el informe
 * de una campaña en marcha) rueda solo. Respeta «reducir movimiento».
 */
export function AnimatedNumber({ value, kind = "number" }: { value: number; kind?: "number" | "percent" }) {
  const [shown, setShown] = useState(value);
  const [live, setLive] = useState(false);

  useEffect(() => {
    if (!live) {
      setShown(kind === "percent" ? 0 : Math.floor(value * 0.9));
      const frame = requestAnimationFrame(() => {
        setLive(true);
        setShown(value);
      });
      return () => cancelAnimationFrame(frame);
    }
    setShown(value);
  }, [value, kind, live]);

  return (
    <NumberFlow
      value={shown}
      locales="es-ES"
      animated={live}
      format={kind === "percent" ? { minimumFractionDigits: 1, maximumFractionDigits: 1 } : { maximumFractionDigits: 0 }}
      suffix={kind === "percent" ? " %" : undefined}
      className="nf-number"
    />
  );
}
