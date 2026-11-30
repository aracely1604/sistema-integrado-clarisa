import { collection, query, orderBy, limit, onSnapshot, addDoc, serverTimestamp, doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { guardarAsignacionReceta } from './RecetaLocalControl';
import { unidadBaseDesdeUnidadMedida } from '../models/UnidadesMedidaModel';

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
      const base = snap.docs.map((d) => {
        const data = d.data();
        return { id: d.id, ...data, cambios: Array.isArray(data.cambios) ? data.cambios : [] };
      });
      const conUsuario = await Promise.all(
        base.map(async (m) => ({ ...m, usuarioNombre: await obtenerNombreUsuario(m.usuario) })),
      );
      callback(conUsuario);
    },
    (error) => {
      console.error('[modificacionesReceta] Falló la consulta del historial:', error);
      callback([]);
    },
  );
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
