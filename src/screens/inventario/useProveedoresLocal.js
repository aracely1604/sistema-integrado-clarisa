import { useEffect, useMemo, useState } from 'react';
import { suscribirProveedoresPorLocal } from '../../controllers/ProveedorControl';

// ─── Constantes ───
const SIN_PROVEEDORES = [];

// ─── Hook ───
export function useProveedoresLocal(local) {
  const [estado, setEstado] = useState({ local: null, lista: SIN_PROVEEDORES });

  useEffect(() => {
    if (!local) return undefined;
    const unsubscribe = suscribirProveedoresPorLocal(local, (lista) => setEstado({ local, lista }));
    return () => unsubscribe?.();
  }, [local]);

  const lista = estado.local === local ? estado.lista : SIN_PROVEEDORES;
  return useMemo(() => lista.filter((p) => p.activo !== false), [lista]);
}
