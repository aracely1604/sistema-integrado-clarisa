import { useEffect, useState } from 'react';

// ─── Carga por tandas al hacer scroll ────────────────────────────────────────
// Muestra `paso` elementos (12 por defecto) y carga otros `paso` cuando el usuario llega al final.
//
//   const { cantidad, hayMas, sentinelRef } = useScrollInfinito(lista.length, 12, [busqueda, filtro]);
//   lista.slice(0, cantidad).map(...)
//   {hayMas && <div ref={sentinelRef}>Cargando más…</div>}   // dentro del contenedor que hace scroll
//
// `reinicio` es una lista de valores (filtros, búsqueda, vista): cuando cambian, vuelve a los primeros 12.
export default function useScrollInfinito(total, paso = 12, reinicio = []) {
  const [cantidad, setCantidad] = useState(paso);
  const [nodo, setNodo] = useState(null);
  const claveReinicio = JSON.stringify(reinicio);

  useEffect(() => { setCantidad(paso); }, [claveReinicio, paso]);

  const hayMas = cantidad < total;

  // Se crea de nuevo en cada tanda: si la pantalla aún no se llena, dispara otra carga
  useEffect(() => {
    if (!nodo || !hayMas) return undefined;
    const observador = new IntersectionObserver((entradas) => {
      if (entradas.some((e) => e.isIntersecting)) setCantidad((c) => Math.min(c + paso, total));
    }, { rootMargin: '200px' });
    observador.observe(nodo);
    return () => observador.disconnect();
  }, [nodo, hayMas, cantidad, total, paso]);

  return { cantidad, hayMas, sentinelRef: setNodo };
}