"use client";

import { Select } from "./ui";

/** Desplegable que envía su formulario al cambiar, como un filtro. */
export function AutoSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <Select {...props} onChange={(event) => event.currentTarget.form?.requestSubmit()} />;
}
