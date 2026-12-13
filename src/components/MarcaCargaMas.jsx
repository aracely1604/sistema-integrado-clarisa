// ─── Indicador "Cargando más…" con círculo giratorio ─────────────────────────
// Va al final de la lista, dentro del contenedor que hace scroll, y se pasa como `sentinelRef`
// el que devuelve useScrollInfinito: cuando entra en pantalla empieza la carga de la siguiente tanda.
const CSS = `
.mcm-giro { width: 18px; height: 18px; flex: none; border: 2px solid currentColor; border-right-color: transparent;
  border-radius: 50%; animation: mcm-girar .8s linear infinite; }
@keyframes mcm-girar { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .mcm-giro { animation-duration: 2.4s; } }
`;

export default function MarcaCargaMas({ sentinelRef, texto = 'Cargando más…' }) {
  return (
    <div
      ref={sentinelRef}
      role="status"
      aria-live="polite"
      style={{
        gridColumn: '1 / -1', display: 'flex', alignItems: 'center', justifyContent: 'center',
        gap: 10, padding: '20px 12px', fontSize: 12, opacity: 0.7,
      }}
    >
      <style>{CSS}</style>
      <span className="mcm-giro" aria-hidden="true" />
      <span>{texto}</span>
    </div>
  );
}