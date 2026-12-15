import { useEffect, useMemo, useState } from 'react';
import { suscribirRecetasConEstadoLocal } from '../../controllers/RecetaLocalControl';
import { resumirRecetasLocal } from '../../models/RecetaLocalModel';

// ─── Constantes ───
const SIN_RECETAS = [];
const SIN_PRODUCTOS = [];

// ─── Hook ───
export function useRecetasLocal(local, productosLocal = SIN_PRODUCTOS) {
  const [estado, setEstado] = useState({ local: null, lista: SIN_RECETAS });

  useEffect(() => {
    const unsubscribe = suscribirRecetasConEstadoLocal(local, (lista) => setEstado({ local, lista }));
    return () => unsubscribe?.();
  }, [local]);

  const cargando = estado.local !== local;
  const lista = cargando ? SIN_RECETAS : estado.lista;

  // El resumen se calcula igual que antes; a cada receta se le suma la foto del producto elaborado
  const resumen = useMemo(() => {
    const base = resumirRecetasLocal(lista, productosLocal);
    const fotoPorId = new Map(lista.map(({ receta }) => [receta.id, receta.imagenUrl ?? '']));
    return { ...base, recetas: (base.recetas ?? []).map((r) => ({ ...r, imagenUrl: fotoPorId.get(r.id) ?? '' })) };
  }, [lista, productosLocal]);

  return { resumen, cargando };
}