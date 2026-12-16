import {
  collection, doc, onSnapshot, runTransaction,
} from 'firebase/firestore';
import { db } from '../firebase';
import { LocalProductoModel } from '../models/LocalProductoModel';
import { suscribirProductosGlobales } from './ProductoControl';
import { suscribirRecetasConEstadoLocal } from './RecetaLocalControl';
import { resolverRecetaVenta, consumoTotalPorProducto, lineaParaGuardar } from '../models/VentaModel';
import { redondear, contenidoEfectivo } from '../models/UnidadesMedidaModel';

// ─── Referencias ───
const refProductoLocal = (localId, idProducto) =>
  doc(db, 'locales', localId, 'productos', idProducto);

// ─── Productos vendibles de un local (en vivo) ───
export function suscribirProductosVenta(localId, callback) {
  let delLocal = [];
  let globales = new Map();

  const emitir = () => {
    const lista = delLocal
      .filter((lp) => lp.activo && globales.has(lp.idProducto))
      .map((lp) => {
        const g = globales.get(lp.idProducto);
        const enOferta = lp.ofertaActiva === true && lp.oferta > 0;
        return {
          id:           lp.idProducto,
          nombre:       g.nombre,
          categoria:    g.categoria,
          codigoBarra:  g.codigoBarra,
          imagenUrl:    g.imagenUrl || '',
          unidadMedida: g.unidadMedida,
          precio:       enOferta ? lp.oferta : lp.precioVenta,
          precioNormal: lp.precioVenta,
          enOferta,
          stockActual:  lp.stockActual,
          stockMinimo:  lp.stockMinimo,
          usoReceta:    lp.usoReceta,
          venta:        lp.venta,
          ...contenidoEfectivo(g, lp),
        };
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    callback(lista);
  };

  const unsubLocal = onSnapshot(
    collection(db, 'locales', localId, 'productos'),
    (snap) => {
      delLocal = snap.docs.map((d) => {
        const lp = LocalProductoModel.fromFirebase(d.id, d.data());
        lp.contenidoPorUnidad = Number(d.data().contenidoPorUnidad) || 0;
        lp.unidadContenido = d.data().unidadContenido ?? null;
        return lp;
      });
      emitir();
    },
  );

  const unsubGlobal = suscribirProductosGlobales((lista) => {
    globales = new Map(lista.map((p) => [p.id, p]));
    emitir();
  });

  return () => { unsubLocal(); unsubGlobal(); };
}

// ─── Recetas vendibles de un local (en vivo) ───
export function suscribirRecetasVenta(localId, callback) {
  return suscribirRecetasConEstadoLocal(localId, (lista) => {
    callback(
      lista
        .map(resolverRecetaVenta)
        .filter(Boolean)
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    );
  });
}

// ─── Descontar stock + guardar en `ventas` (ATÓMICO) ───
async function descontarStockYGuardarEnVentas(localId, documento, { tipo, mensajeSinStock }) {
  const lineas = documento.productos || [];

  const requeridos = consumoTotalPorProducto(lineas);

  await runTransaction(db, async (tx) => {
    const ids   = [...requeridos.keys()];
    const refs  = ids.map((id) => refProductoLocal(localId, id));
    const snaps = await Promise.all(refs.map((ref) => tx.get(ref)));

    const faltantes = [];
    snaps.forEach((snap, i) => {
      const { nombre, pedido } = requeridos.get(ids[i]);
      const disponible = snap.exists() ? Number(snap.data().stockActual) || 0 : 0;
      if (redondear(disponible) < redondear(pedido)) faltantes.push({ id: ids[i], nombre, disponible, pedido });
    });

    if (faltantes.length > 0) {
      const err = new Error(mensajeSinStock);
      err.faltantes = faltantes;
      throw err;
    }

    const ahora = new Date().toISOString();

    snaps.forEach((snap, i) => {
      const { pedido } = requeridos.get(ids[i]);
      const stockAnterior = Number(snap.data().stockActual) || 0;
      tx.update(refs[i], { stockActual: redondear(stockAnterior - pedido), actualizadoEn: ahora });
    });

    tx.set(doc(db, 'ventas', documento.id), {
      ...documento,
      productos: lineas.map(lineaParaGuardar),
      tipo,
      ...(tipo === 'autoconsumo' ? { metodoPago: 'Autoconsumo' } : {}),
    });
  });
}

// ─── Registro de ventas y autoconsumos ───
export function registrarVentaConStock(localId, venta) {
  return descontarStockYGuardarEnVentas(localId, venta, {
    tipo: 'venta',
    mensajeSinStock: 'Stock insuficiente',
  });
}

export function registrarAutoconsumoConStock(localId, registro) {
  return descontarStockYGuardarEnVentas(localId, registro, {
    tipo: 'autoconsumo',
    mensajeSinStock: 'Stock insuficiente para registrar el autoconsumo.',
  });
}