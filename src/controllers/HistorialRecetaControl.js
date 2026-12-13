import {
  collection, query, orderBy, limit, startAfter, onSnapshot, getDocs, addDoc, serverTimestamp, doc, getDoc,
} from 'firebase/firestore';
import { db } from '../firebase';
import { guardarAsignacionReceta } from './RecetaLocalControl';
import { unidadBaseDesdeUnidadMedida } from '../models/UnidadesMedidaModel';
import { VISTA_PREVIA_HISTORIAL, TAMANO_PAGINA_HISTORIAL } from './HistorialStockControl';

// ─── Referencias ───
export function modificacionesRecetaColRef(local, idReceta) {
  return collection(db, 'locales', local, 'recetas', idReceta, 'modificaciones');
}

// ─── Nombre del usuario ───
const cacheUsuarios = new Map();

async function obtenerNombreUsuario(uid) {
  if (!uid) return null;
  if (cacheUsuarios.has(uid)) return cacheUsuarios.get(uid);
  const snap = await getDoc(doc(db, 'usuarios', uid));
  const nombre = snap.exists() ? (snap.data().nombre ?? null) : null;
  cacheUsuarios.set(uid, nombre);
  return nombre;
}

// ─── Stock de un producto del local ───
export function leerStockBase(producto) {
  if (!producto) return { stock: null, unidad: 'uds' };
  const stock = producto.stockActual ?? producto.stock ?? null;
  const unidad = unidadBaseDesdeUnidadMedida(producto.unidad ?? producto.unidadMedida);
  return { stock: stock === null ? null : Number(stock), unidad };
}

// ─── Conversión de documentos (compartida) ───
async function mapearModificaciones(docs) {
  const base = docs.map((d) => {
    const data = d.data();
    return { id: d.id, ...data, cambios: Array.isArray(data.cambios) ? data.cambios : [] };
  });
  return Promise.all(
    base.map(async (m) => ({ ...m, usuarioNombre: await obtenerNombreUsuario(m.usuario) })),
  );
}

// ─── Suscripción al historial ───
export function suscribirModificacionesReceta(local, idReceta, callback, opciones = {}) {
  if (!local || !idReceta) {
    callback([]);
    return () => {};
  }

  const restricciones = [orderBy('fecha', 'desc')];
  if (opciones.limite) restricciones.push(limit(opciones.limite));
  const q = query(modificacionesRecetaColRef(local, idReceta), ...restricciones);

  return onSnapshot(
    q,
    async (snap) => {
      callback(await mapearModificaciones(snap.docs));
    },
    (error) => {
      console.error('[modificacionesReceta] Falló la consulta del historial:', error);
      callback([]);
    },
  );
}

// ─── Historial paginado (cabeza en vivo + páginas por cursor) ───
// Igual que en productos: los más recientes se escuchan en vivo (VISTA_PREVIA_HISTORIAL + 1 lecturas) y las
// páginas siguientes se piden una sola vez con getDocs + startAfter, de TAMANO_PAGINA_HISTORIAL en
// TAMANO_PAGINA_HISTORIAL. Cada pedido trae un documento de más, solo para saber si quedan más.
const consultaModificaciones = (local, idReceta, ...extra) => query(
  modificacionesRecetaColRef(local, idReceta), orderBy('fecha', 'desc'), ...extra,
);

function recortarPagina(docs, tamano) {
  const usados = docs.slice(0, tamano);
  return { docs: usados, hayMas: docs.length > tamano, cursor: usados[usados.length - 1] ?? null };
}

// callback({ items, hayMas, cursor }): `cursor` es el último documento cargado, para pedir la página siguiente
export function suscribirCabezaModificacionesReceta(local, idReceta, callback, onError) {
  if (!local || !idReceta) {
    callback({ items: [], hayMas: false, cursor: null });
    return () => {};
  }

  let cancelado = false;
  let secuencia = 0;

  const unsubscribe = onSnapshot(
    consultaModificaciones(local, idReceta, limit(VISTA_PREVIA_HISTORIAL + 1)),
    async (snap) => {
      const miSecuencia = ++secuencia;
      const pagina = recortarPagina(snap.docs, VISTA_PREVIA_HISTORIAL);
      const items = await mapearModificaciones(pagina.docs);
      if (cancelado || miSecuencia !== secuencia) return;
      callback({ items, hayMas: pagina.hayMas, cursor: pagina.cursor });
    },
    (error) => {
      console.error('[modificacionesReceta] Falló la consulta del historial:', error);
      if (onError) onError(error);
    },
  );

  return () => { cancelado = true; unsubscribe(); };
}

// Pide la página que sigue después de `cursor` (una sola lectura, sin escucha en vivo)
export async function obtenerPaginaModificacionesReceta(local, idReceta, cursor) {
  if (!local || !idReceta || !cursor) return { items: [], hayMas: false, cursor: null };

  const snap = await getDocs(
    consultaModificaciones(local, idReceta, startAfter(cursor), limit(TAMANO_PAGINA_HISTORIAL + 1)),
  );
  const pagina = recortarPagina(snap.docs, TAMANO_PAGINA_HISTORIAL);
  return { items: await mapearModificaciones(pagina.docs), hayMas: pagina.hayMas, cursor: pagina.cursor ?? cursor };
}

// ─── Cálculo de cambios ───
export function calcularCambiosAsignacion({ receta, asignacionAnterior, asignacionNueva, productosLocal }) {
  const cambios = [];

  const precioAnterior = Number(asignacionAnterior.precioVenta);
  const precioNuevo = Number(asignacionNueva.precioVenta);
  if (precioAnterior !== precioNuevo) {
    cambios.push({ campo: 'precioVenta', anterior: precioAnterior, nuevo: precioNuevo });
  }

  receta.ingredientes.forEach((ing) => {
    const idAnterior = asignacionAnterior.ingredientes
      .find((a) => a.idIngredienteGlobal === ing.id)?.idProductoLocal ?? null;
    const idNuevo = asignacionNueva.ingredientes
      .find((a) => a.idIngredienteGlobal === ing.id)?.idProductoLocal ?? null;
    if (idAnterior === idNuevo) return;

    const prodAnterior = productosLocal.find((p) => p.id === idAnterior);
    const prodNuevo = productosLocal.find((p) => p.id === idNuevo);
    const sAnterior = leerStockBase(prodAnterior);
    const sNuevo = leerStockBase(prodNuevo);

    cambios.push({
      campo: 'ingrediente',
      idIngrediente: ing.id,
      ingrediente: ing.nombre,
      idProductoAnterior: idAnterior,
      idProductoNuevo: idNuevo,
      anterior: prodAnterior?.nombre ?? null,
      nuevo: prodNuevo?.nombre ?? null,
      stockAnterior: sAnterior.stock,
      stockNuevo: sNuevo.stock,
      unidadAnterior: sAnterior.unidad,
      unidadNueva: sNuevo.unidad,
    });
  });

  return cambios;
}

// ─── Guardar cambios ───
export async function guardarCambiosAsignacionReceta({
  local, receta, asignacionAnterior, asignacionNueva, productosLocal, usuario,
}) {
  const cambios = calcularCambiosAsignacion({ receta, asignacionAnterior, asignacionNueva, productosLocal });
  if (cambios.length === 0) return { guardada: asignacionAnterior, cambios };

  const guardada = await guardarAsignacionReceta(local, asignacionNueva);

  try {
    const uid = typeof usuario === 'string' ? usuario : (usuario?.uid ?? usuario?.id ?? null);
    await addDoc(modificacionesRecetaColRef(local, receta.id), {
      fecha: serverTimestamp(),
      usuario: uid,
      cambios,
    });
  } catch (error) {
    console.error('[modificacionesReceta] El cambio se guardó, pero no se pudo registrar en el historial:', error);
  }

  return { guardada, cambios };
}