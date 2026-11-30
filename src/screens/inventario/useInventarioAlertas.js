import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { suscribirProductosLocalEnriquecidos } from '../../controllers/RecetaLocalControl';
import { suscribirVencimientosProximos, suscribirMovimientosHoy } from '../../controllers/HistorialStockControl';
import {
  cambiarOfertaActivaProductoLocal, suscribirProductosLocal, sincronizarProveedoresDeProducto,
} from '../../controllers/LocalProductoControl';
import {
  unidadBaseDesdeUnidadMedida, convertirBaseAIngreso, etiquetaUnidadIngreso,
} from './gestionProductosData';
import { DIAS_VENCIMIENTO_MAX, getLevel, getVencLevel, formatearPrecio } from './inventarioHelpers';
import { diasHastaVencimiento, formatFechaVencimiento } from './VencimientoUtils';

// ─── Constantes ───────────────────────────────────────────────────────────────
const DURACION_AVISO_MS = 8000;

const SIN_PRODUCTOS = [];
const SIN_MOVIMIENTOS = [];
const SIN_VENCIMIENTOS = new Map();
const SIN_DATOS_LOCAL = new Map();

// ─── Cambio de día ────────────────────────────────────────────────────────────
function useCambioDeDia() {
  const [dia, setDia] = useState(0);

  useEffect(() => {
    const clave = () => {
      const d = new Date();
      return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    };
    let ultima = clave();
    let timer;

    const revisar = () => {
      const actual = clave();
      if (actual !== ultima) {
        ultima = actual;
        setDia((n) => n + 1);
      }
    };
    const programar = () => {
      const ahora = new Date();
      const medianoche = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + 1, 0, 0, 1);
      timer = setTimeout(() => { revisar(); programar(); }, medianoche - ahora);
    };
    const alVolver = () => { if (document.visibilityState === 'visible') revisar(); };

    programar();
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, []);

  return dia;
}

// ─── Formato de fechas ────────────────────────────────────────────────────────
function formatHora(fecha) {
  if (!fecha || typeof fecha.toDate !== 'function') return '--:--';
  return fecha.toDate().toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });
}

function formatFechaCorta(fecha) {
  if (!fecha || typeof fecha.toDate !== 'function') return 'fecha desconocida';
  return fecha.toDate().toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric' });
}

// ─── Hook principal ───────────────────────────────────────────────────────────
export function useInventarioAlertas(local) {
  const [productosEst, setProductosEst] = useState({ local: null, lista: SIN_PRODUCTOS });
  const [datosLocalEst, setDatosLocalEst] = useState({ local: null, mapa: SIN_DATOS_LOCAL });
  const [vencEst, setVencEst] = useState({ local: null, mapa: SIN_VENCIMIENTOS });
  const [movEst, setMovEst] = useState({ local: null, lista: SIN_MOVIMIENTOS });
  const [avisos, setAvisos] = useState([]);
  const dia = useCambioDeDia();

  const productosEnriquecidos = productosEst.local === local ? productosEst.lista : SIN_PRODUCTOS;
  const datosLocal = datosLocalEst.local === local ? datosLocalEst.mapa : SIN_DATOS_LOCAL;

  const productos = useMemo(() => productosEnriquecidos.map((p) => {
    const propio = datosLocal.get(p.id);
    return propio
      ? {
          ...p,
          precioVenta: propio.precioVenta, oferta: propio.oferta, ofertaActiva: propio.ofertaActiva,
          idsProveedores: propio.idsProveedores,
        }
      : p;
  }), [productosEnriquecidos, datosLocal]);
  const vencimientosPorProducto = vencEst.local === local ? vencEst.mapa : SIN_VENCIMIENTOS;
  const movimientosHoy = movEst.local === local ? movEst.lista : SIN_MOVIMIENTOS;

  // ─── Avisos flotantes ─────────────────────────────────────────────────────
  const descartarAviso = useCallback((id) => {
    setAvisos((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const agregarAviso = useCallback((texto) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setAvisos((prev) => [...prev, { id, texto }]);
    setTimeout(() => descartarAviso(id), DURACION_AVISO_MS);
  }, [descartarAviso]);

  // ─── Suscripciones ────────────────────────────────────────────────────────
  useEffect(() => {
    const unsubscribe = suscribirProductosLocalEnriquecidos(local, (lista) => setProductosEst({ local, lista }));
    return () => unsubscribe?.();
  }, [local]);

  useEffect(() => {
    const unsubscribe = suscribirProductosLocal(local, (lista) => {
      setDatosLocalEst({ local, mapa: new Map(lista.map((p) => [p.idProducto, p])) });
    });
    return () => unsubscribe?.();
  }, [local]);

  useEffect(() => {
    const unsubscribe = suscribirVencimientosProximos(local, (mapa) => setVencEst({ local, mapa }));
    return () => unsubscribe?.();
  }, [local]);

  useEffect(() => {
    const unsubscribe = suscribirMovimientosHoy(local, (lista) => setMovEst({ local, lista }));
    return () => unsubscribe?.();
  }, [local, dia]);

  // ─── STOCK_DATA-shaped ──────────────────────────────────────────────────
  const stockData = useMemo(() => productos.map((p) => {
    const unidadBase = unidadBaseDesdeUnidadMedida(p.unidadMedida);
    const min = convertirBaseAIngreso(p.stockMinimo, unidadBase);
    return {
      id: p.id,
      nombre: p.nombre,
      local,
      qty: convertirBaseAIngreso(p.stockActual, unidadBase),
      min,
      max: Math.max(min * 2, 1),
      unit: etiquetaUnidadIngreso(unidadBase),
      idsProveedores: p.idsProveedores ?? null,
    };
  }), [productos, local]);

  // ─── Proveedores de productos antiguos ──────────────────────────────────
  const proveedoresSincronizados = useRef(new Set());
  useEffect(() => {
    stockData.forEach((item) => {
      if (item.idsProveedores !== null) return;
      if (!['out', 'critical', 'low'].includes(getLevel(item))) return;
      const clave = `${local}:${item.id}`;
      if (proveedoresSincronizados.current.has(clave)) return;
      proveedoresSincronizados.current.add(clave);
      sincronizarProveedoresDeProducto(local, item.id)
        .catch((error) => console.error(`[proveedores] No se pudieron reconstruir los de "${item.nombre}":`, error));
    });
  }, [stockData, local]);

  // ─── VENCIMIENTOS_DATA-shaped ───────────────────────────────────────────
  const vencimientosData = useMemo(() => {
    const productosPorId = new Map(productos.map((p) => [p.id, p]));
    const lista = [];
    vencimientosPorProducto.forEach((info, idProducto) => {
      const producto = productosPorId.get(idProducto);
      if (!producto) return;
      if (!(Number(producto.stockActual) > 0)) return;
      const dias = diasHastaVencimiento(info.fechaVencimiento);
      if (dias === null || dias > DIAS_VENCIMIENTO_MAX) return;
      const unidadBase = unidadBaseDesdeUnidadMedida(producto.unidadMedida);
      lista.push({
        id: idProducto,
        nombre: producto.nombre,
        local,
        vence: dias,
        unit: dias === 1 ? 'día' : 'días',
        qty: convertirBaseAIngreso(producto.stockActual, unidadBase),
        unitQty: etiquetaUnidadIngreso(unidadBase),
        unidadBase,
        precioVenta: Number(producto.precioVenta) || 0,
        oferta: Number(producto.oferta) || 0,
        ofertaActiva: Boolean(producto.ofertaActiva),
        fechaVencimiento: formatFechaVencimiento(info.fechaVencimiento),
        fechaVencimientoRaw: info.fechaVencimiento,
        fechaReposicion: formatFechaCorta(info.fecha),
        lote: formatFechaCorta(info.fecha),
      });
    });
    return lista;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vencimientosPorProducto, productos, local, dia]);

  // ─── Ofertas activas ────────────────────────────────────────────────────
  const ofertasActivas = useMemo(() => productos
    .filter((p) => p.ofertaActiva && Number(p.oferta) > 0 && Number(p.stockActual) > 0)
    .map((p) => {
      const unidadBase = unidadBaseDesdeUnidadMedida(p.unidadMedida);
      return {
        id: p.id,
        nombre: p.nombre,
        local,
        precioVenta: Number(p.precioVenta) || 0,
        oferta: Number(p.oferta) || 0,
        qty: convertirBaseAIngreso(p.stockActual, unidadBase),
        unitQty: etiquetaUnidadIngreso(unidadBase),
      };
    }), [productos, local]);

  // ─── Oferta automática para productos críticos ──────────────────────────
  const ofertasIntentadas = useRef(new Set());
  useEffect(() => {
    vencimientosData.forEach((item) => {
      if (getVencLevel(item.vence) !== 'critical') return;
      if (item.ofertaActiva || !(item.oferta > 0)) return;

      const clave = `${item.local}:${item.id}`;
      if (ofertasIntentadas.current.has(clave)) return;
      ofertasIntentadas.current.add(clave);

      cambiarOfertaActivaProductoLocal(item.local, item.id, true)
        .then(() => agregarAviso(
          `Oferta activada automáticamente: ${item.nombre} ${item.vence === 0 ? 'vence hoy' : `vence en ${item.vence} ${item.unit}`} ` +
          `y ahora se vende a ${formatearPrecio(item.oferta)} (antes ${formatearPrecio(item.precioVenta)}).`,
        ))
        .catch((error) => console.error(`[oferta automática] No se pudo activar la oferta de "${item.nombre}":`, error));
    });
  }, [vencimientosData, agregarAviso]);

  // ─── inventarioReciente-shaped ("ingresados hoy") ───────────────────────
  const inventarioReciente = useMemo(() => {
    const productosPorId = new Map(productos.map((p) => [p.id, p]));
    const ahora = new Date();
    const hoyKey = [
      ahora.getFullYear(),
      String(ahora.getMonth() + 1).padStart(2, '0'),
      String(ahora.getDate()).padStart(2, '0'),
    ].join('-');
    return movimientosHoy
      .filter((mov) => mov.tipoMovimiento !== 'merma')
      .map((mov) => {
        const producto = productosPorId.get(mov.idProducto);
        const unidadBase = producto ? unidadBaseDesdeUnidadMedida(producto.unidadMedida) : 'uds';
        return {
          id: mov.id,
          nombre: producto?.nombre ?? 'Producto',
          cantidad: convertirBaseAIngreso(mov.cantidad, unidadBase),
          unit: etiquetaUnidadIngreso(unidadBase),
          local,
          hora: formatHora(mov.fecha),
          fecha: hoyKey,
        };
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [movimientosHoy, productos, local, dia]);

  return {
    stockData, vencimientosData, inventarioReciente, ofertasActivas,
    productosLocal: productos,
    avisos, agregarAviso, descartarAviso,
  };
}
