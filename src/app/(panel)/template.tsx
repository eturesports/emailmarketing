/** Cada pantalla entra con un fundido corto al navegar. */
export default function PanelTemplate({ children }: { children: React.ReactNode }) {
  return <div className="page-in">{children}</div>;
}
