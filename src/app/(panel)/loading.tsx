/** Esqueleto que se ve al instante mientras el servidor prepara la pantalla. */
export default function PanelLoading() {
  return (
    <div aria-busy="true" aria-label="Cargando" className="space-y-6">
      <div className="space-y-2">
        <div className="skeleton h-7 w-48" />
        <div className="skeleton h-4 w-80 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="skeleton h-28 rounded-card" />
        ))}
      </div>
      <div className="skeleton h-72 rounded-card" />
    </div>
  );
}
