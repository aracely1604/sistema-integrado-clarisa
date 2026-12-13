import { useEffect, useRef, useState } from 'react';

// Pausa (ms) que se muestra el círculo de carga antes de revelar la siguiente tanda de tarjetas
export const RETARDO_CARGA_MS = 500;

// ─── Carga por tandas al hacer scroll ────────────────────────────────────────
// Muestra `paso` elementos (12 por defecto) y carga otros `paso` cuando el usuario llega al final.
//
//   const { cantidad, hayMas, sentinelRef } = useScrollInfinito(lista.length, 12, [busqueda, filtro], RETARDO_CARGA_MS);
//   lista.slice(0, cantidad).map(...)
//   {hayMas && <MarcaCargaMas sentinelRef={sentinelRef} />}   // dentro del contenedor que hace scroll
//
// `reinicio` es una lista de valores (filtros, búsqueda, vista): cuando cambian, vuelve a los primeros 12.
// `retardoMs` (opcional, 0 = sin pausa): al llegar al final se muestra el círculo de carga ese tiempo y
// recién entonces aparece la siguiente tanda. Es solo visual: los datos ya están en memoria.
export default function useScrollInfinito(total, paso = 12, reinicio = [], retardoMs = 0) {
  const [cantidad, setCantidad] = useState(paso);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [nodo, setNodo] = useState(null);
  const temporizadorRef = useRef(null);
  const claveReinicio = JSON.stringify(reinicio);

  // Al cambiar filtros/búsqueda: primera tanda y se cancela cualquier carga en curso
  useEffect(() => {
    clearTimeout(temporizadorRef.current);
    temporizadorRef.current = null;
    setCargandoMas(false);
    setCantidad(paso);
  }, [claveReinicio, paso]);

  useEffect(() => () => clearTimeout(temporizadorRef.current), []);

  const hayMas = cantidad < total;

  // Se crea de nuevo en cada tanda: si la pantalla aún no se llena, dispara otra carga
  useEffect(() => {
    if (!nodo || !hayMas || cargandoMas) return undefined;
    const observador = new IntersectionObserver((entradas) => {
      if (!entradas.some((e) => e.isIntersecting)) return;

      if (retardoMs <= 0) {
        setCantidad((c) => Math.min(c + paso, total));
        return;
      }

      observador.disconnect();
      setCargandoMas(true);
      temporizadorRef.current = setTimeout(() => {
        temporizadorRef.current = null;
        setCantidad((c) => Math.min(c + paso, total));
        setCargandoMas(false);
      }, retardoMs);
    // Con pausa, la carga empieza cuando el indicador ya está a la vista (así se nota); sin pausa se adelanta
    }, { rootMargin: retardoMs > 0 ? '0px' : '200px' });
    observador.observe(nodo);
    return () => observador.disconnect();
  }, [nodo, hayMas, cantidad, total, paso, retardoMs, cargandoMas]);

  return { cantidad, hayMas, cargandoMas, sentinelRef: setNodo };
}