import { useEffect, useMemo, useState } from 'react';
import { suscribirRecetasConEstadoLocal } from '../../controllers/RecetaLocalControl';
import { resumirRecetasLocal } from '../../models/RecetaLocalModel';

// ─── Constantes ───────────────────────────────────────────────────────────────
const SIN_RECETAS = [];
const SIN_PRODUCTOS = [];

// ─── Hook ─────────────────────────────────────────────────────────────────────
export function useRecetasLocal(local, productosLocal = SIN_PRODUCTOS) {
  const [estado, setEstado] = useState({ local: null, lista: SIN_RECETAS });

  useEffect(() => {
    const unsubscribe = suscribirRecetasConEstadoLocal(local, (lista) => setEstado({ local, lista }));
    return () => unsubscribe?.();
  }, [local]);

  const cargando = estado.local !== local;
  const lista = cargando ? SIN_RECETAS : estado.lista;

  const resumen = useMemo(() => resumirRecetasLocal(lista, productosLocal), [lista, productosLocal]);

  return { resumen, cargando };
}
