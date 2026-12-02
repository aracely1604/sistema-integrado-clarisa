import { useEffect, useState } from 'react';
import { suscribirCategorias } from './CategoriaControl';

// ─── Hook de categorías ───
export function useCategorias(base = []) {
  const [categorias, setCategorias] = useState([]);

  useEffect(() => {
    const cancelar = suscribirCategorias(setCategorias, base);
    return () => cancelar?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return categorias;
}
