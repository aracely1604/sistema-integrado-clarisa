// ─── Controller: Asignación de recetas por local ───

import { getDoc, getDocs, doc, setDoc, updateDoc, onSnapshot } from 'firebase/firestore';
import { recetasColRef, productosColRef } from '../models/LocalModel';
import { obtenerRecetasGlobales, suscribirRecetasGlobales } from './RecetaControl';
import { suscribirCompartido } from './SuscripcionesCompartidas';
import { obtenerProductosGlobales, suscribirProductosGlobales } from './ProductoControl';
import { suscribirProductosLocal } from './LocalProductoControl';
import { validarAsignacion, esAsignacionValida } from '../models/RecetaLocalModel';
import { contenidoEfectivo } from '../models/UnidadesMedidaModel';

// ─── Productos del local ───

export async function obtenerProductosLocal(local) {
  const [snapshotLocal, globales] = await Promise.all([
    getDocs(productosColRef(local)),
    obtenerProductosGlobales(),
  ]);

  const globalesPorId = new Map(globales.map((p) => [p.id, p]));

  return snapshotLocal.docs.map((d) => {
    const datosLocal = d.data();
    const global = globalesPorId.get(d.id);
    return {
      id: d.id,
      nombre: global?.nombre ?? 'Producto sin datos en catálogo global',
      categoria: global?.categoria ?? '',
      unidadMedida: global?.unidadMedida ?? 'unidad',
      vence: global?.vence !== false,
      codigoBarra: global?.codigoBarra ?? '',
      imagenUrl: global?.imagenUrl ?? '',
      stockActual: datosLocal.stockActual ?? 0,
      stockMinimo: datosLocal.stockMinimo ?? 0,
      precioVenta: datosLocal.precioVenta ?? 0,
      activo: datosLocal.activo ?? true,
      usoReceta: datosLocal.usoReceta ?? false,
      ...contenidoEfectivo(global, datosLocal),
    };
  });
}

// ─── Lo mismo, pero EN VIVO ───

export function suscribirProductosLocalEnriquecidos(local, callback) {
  let ultimosLocales = null;
  let ultimosGlobales = null;

  function recalcular() {
    if (ultimosLocales === null || ultimosGlobales === null) return;
    const globalesPorId = new Map(ultimosGlobales.map((g) => [g.id, g]));
    const productos = ultimosLocales.map((lp) => {
      const global = globalesPorId.get(lp.idProducto);
      return {
        id: lp.idProducto,
        nombre: global?.nombre ?? 'Producto sin datos en catálogo global',
        categoria: global?.categoria ?? '',
        unidadMedida: global?.unidadMedida ?? 'unidad',
        vence: global?.vence !== false,
        codigoBarra: global?.codigoBarra ?? '',
        imagenUrl: global?.imagenUrl ?? '',
        stockActual: lp.stockActual,
        stockMinimo: lp.stockMinimo,
        precioVenta: lp.precioVenta,
        activo: lp.activo,

        usoReceta: lp.usoReceta,
        ...contenidoEfectivo(global, lp),
      };
    });
    callback(productos);
  }

  const unsubLocal = suscribirProductosLocal(local, (lista) => { ultimosLocales = lista; recalcular(); });
  const unsubGlobal = suscribirProductosGlobales((lista) => { ultimosGlobales = lista; recalcular(); });

  return () => {
    unsubLocal();
    unsubGlobal();
  };
}

// ─── Recetas globales + su estado de asignación en este local ───

export async function obtenerRecetasConEstadoLocal(local) {
  const [recetasGlobales, snapshotLocal] = await Promise.all([
    obtenerRecetasGlobales(),
    getDocs(recetasColRef(local)),
  ]);

  const asignacionesPorId = new Map(
    snapshotLocal.docs.map(d => [d.id, { id: d.id, ...d.data() }])
  );

  return recetasGlobales.map(receta => ({
    receta,
    asignacion: asignacionesPorId.get(receta.id) ?? null,
  }));
}

// ─── Lo mismo, pero EN VIVO ───

// Las dos lecturas (catálogo de recetas y asignaciones del local) son escuchas compartidas: reabrir el
// modal dentro del plazo de gracia no vuelve a leerlas, solo llegan los documentos que cambiaron.
// `alError` (opcional) se avisa si alguna de las dos escuchas falla.
export function suscribirRecetasConEstadoLocal(local, callback, alError) {
  let globales = null;
  let asignaciones = null;

  function emitir() {
    if (globales === null || asignaciones === null) return;
    const asignacionesPorId = new Map(asignaciones.map((a) => [a.id, a]));
    callback(globales.map((receta) => ({ receta, asignacion: asignacionesPorId.get(receta.id) ?? null })));
  }

  const alFallar = (err) => {
    console.error('[recetas] No se pudo leer en vivo:', err);
    if (alError) alError(err);
  };

  const unsubGlobales = suscribirRecetasGlobales((lista) => { globales = lista; emitir(); }, alFallar);
  const unsubLocal = suscribirCompartido(`recetasAsignadas:${local}`, (emitirValor, fallar) => (
    onSnapshot(
      recetasColRef(local),
      (snap) => emitirValor(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (error) => { console.error('[recetas] No se pudieron leer las asignaciones del local:', error); fallar(error); },
    )
  ), (lista) => { asignaciones = lista; emitir(); }, undefined, alFallar);

  return () => {
    unsubGlobales();
    unsubLocal();
  };
}

// ─── Asignación de un local ───
export async function obtenerAsignacionLocal(local, idRecetaGlobal) {
  const ref = doc(recetasColRef(local), idRecetaGlobal);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() };
}

// ─── Guardar / actualizar asignación ───

export async function guardarAsignacionReceta(local, datosAsignacion) {
  const errores = validarAsignacion(datosAsignacion);
  if (!esAsignacionValida(errores)) {
    const error = new Error('Datos de asignación inválidos');
    error.errores = errores;
    throw error;
  }

  const payload = {
    idRecetaGlobal: datosAsignacion.idRecetaGlobal,
    precioVenta: Number(datosAsignacion.precioVenta),
    activo: Boolean(datosAsignacion.activo),
    ingredientes: datosAsignacion.ingredientes.map(ing => ({
      idIngredienteGlobal: ing.idIngredienteGlobal,
      idProductoLocal: ing.idProductoLocal,
    })),
  };

  const ref = doc(recetasColRef(local), datosAsignacion.idRecetaGlobal);
  await setDoc(ref, payload, { merge: true });
  return { id: datosAsignacion.idRecetaGlobal, ...payload };
}

// ─── Activar / desactivar receta ───
export async function toggleActivoRecetaLocal(local, idRecetaGlobal, activo) {
  const ref = doc(recetasColRef(local), idRecetaGlobal);
  await updateDoc(ref, { activo });
}