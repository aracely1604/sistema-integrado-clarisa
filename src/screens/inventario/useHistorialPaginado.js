import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  suscribirCabezaHistorial,
  obtenerPaginaHistorial,
  VISTA_PREVIA_HISTORIAL,
  TAMANO_PAGINA_HISTORIAL,
} from '../../controllers/HistorialStockControl';
import {
  suscribirCabezaModificacionesReceta,
  obtenerPaginaModificacionesReceta,
} from '../../controllers/HistorialRecetaControl';

export { VISTA_PREVIA_HISTORIAL, TAMANO_PAGINA_HISTORIAL };

// ─── Historial paginado por cursor ───────────────────────────────────────────
// Carga solo los más recientes (en vivo) y, bajo demanda, las páginas siguientes de a 12.
// Cada página se lee una sola vez desde la BD: nada se vuelve a leer al ver más o menos.
//
//   const h = useHistorialPaginado('movimientos', local, producto.id);
//   h.visibles.map(...)   h.verMas()   h.cargarMas()   h.verMenos()
//
// tipo: 'movimientos' | 'modificaciones' (de un producto) | 'modificacionesReceta' (de una receta).
// El tercer parámetro es el id del producto o de la receta.
// activo=false pospone toda lectura (p. ej. pestaña sin abrir).
const FUENTES = {
  movimientos: {
    cabeza: (local, id, alRecibir, alFallar) => suscribirCabezaHistorial('movimientos', local, id, alRecibir, alFallar),
    pagina: (local, id, cursor) => obtenerPaginaHistorial('movimientos', local, id, cursor),
  },
  modificaciones: {
    cabeza: (local, id, alRecibir, alFallar) => suscribirCabezaHistorial('modificaciones', local, id, alRecibir, alFallar),
    pagina: (local, id, cursor) => obtenerPaginaHistorial('modificaciones', local, id, cursor),
  },
  modificacionesReceta: {
    cabeza: suscribirCabezaModificacionesReceta,
    pagina: obtenerPaginaModificacionesReceta,
  },
};

const unirSinDuplicar = (primeros, segundos) => {
  const ids = new Set(primeros.map((i) => i.id));
  return [...primeros, ...segundos.filter((i) => !ids.has(i.id))];
};

export default function useHistorialPaginado(tipo, local, idProducto, activo = true) {
  const [cabeza, setCabeza] = useState([]);
  const [extras, setExtras] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [expandido, setExpandido] = useState(false);
  const [hayMasCabeza, setHayMasCabeza] = useState(false);
  const [hayMasExtras, setHayMasExtras] = useState(null); // null = aún no se pidió ninguna página

  const cursorRef = useRef(null);          // último documento cargado (cabeza o última página)
  const cabezaPrevRef = useRef([]);        // cabeza anterior, para detectar los desplazados
  const paginaPedidaRef = useRef(false);
  const cargandoMasRef = useRef(false);
  const generacionRef = useRef(0);         // invalida respuestas de un producto/local anterior

  // ─── Cabeza en vivo ───
  useEffect(() => {
    if (!activo) return undefined;

    generacionRef.current += 1;
    cursorRef.current = null;
    cabezaPrevRef.current = [];
    paginaPedidaRef.current = false;
    cargandoMasRef.current = false;
    setCabeza([]);
    setExtras([]);
    setExpandido(false);
    setHayMasCabeza(false);
    setHayMasExtras(null);
    setCargandoMas(false);
    setCargando(true);

    return FUENTES[tipo].cabeza(
      local, idProducto,
      ({ items, hayMas, cursor }) => {
        // Si llega un registro nuevo, el más antiguo de la cabeza sale de ella: pasa a la lista
        // cargada (sin leerlo otra vez) para que no quede un hueco entre la cabeza y las páginas.
        const ids = new Set(items.map((i) => i.id));
        const desplazados = cabezaPrevRef.current.filter((i) => !ids.has(i.id));
        cabezaPrevRef.current = items;
        if (paginaPedidaRef.current) {
          if (desplazados.length) setExtras((prev) => unirSinDuplicar(desplazados, prev));
        } else {
          cursorRef.current = cursor;
          setHayMasCabeza(hayMas);
        }
        setCabeza(items);
        setCargando(false);
      },
      () => setCargando(false),
    );
  }, [tipo, local, idProducto, activo]);

  // ─── Siguiente página (12 más) ───
  const cargarMas = useCallback(async () => {
    if (cargandoMasRef.current || !cursorRef.current) return;
    const generacion = generacionRef.current;
    cargandoMasRef.current = true;
    paginaPedidaRef.current = true;
    setCargandoMas(true);
    try {
      const pagina = await FUENTES[tipo].pagina(local, idProducto, cursorRef.current);
      if (generacion !== generacionRef.current) return;
      cursorRef.current = pagina.cursor;
      setExtras((prev) => unirSinDuplicar(prev, pagina.items));
      setHayMasExtras(pagina.hayMas);
    } catch (error) {
      console.error(`[historial] No se pudo cargar más ${tipo}:`, error);
    } finally {
      if (generacion === generacionRef.current) {
        cargandoMasRef.current = false;
        setCargandoMas(false);
      }
    }
  }, [tipo, local, idProducto]);

  const items = useMemo(() => unirSinDuplicar(cabeza, extras), [cabeza, extras]);
  const hayMas = hayMasExtras ?? hayMasCabeza;
  const visibles = expandido ? items : items.slice(0, VISTA_PREVIA_HISTORIAL);
  const mostrarVerMas = !expandido && (items.length > VISTA_PREVIA_HISTORIAL || hayMas);

  // "Ver más": despliega lo ya cargado y, si es la primera vez, trae la primera página
  const verMas = useCallback(() => {
    setExpandido(true);
    if (hayMas && !paginaPedidaRef.current) cargarMas();
  }, [hayMas, cargarMas]);

  const verMenos = useCallback(() => setExpandido(false), []);

  return { items, visibles, cargando, cargandoMas, expandido, hayMas, mostrarVerMas, verMas, cargarMas, verMenos };
}