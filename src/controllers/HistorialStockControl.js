import { collection, query, where, orderBy, limit, startAfter, onSnapshot, doc, getDoc, getDocs } from 'firebase/firestore';
import { db } from '../firebase';
import { HistorialStockModel } from '../models/HistorialStockModel';
import { proveedorGlobalDocRef, modificacionesProductoColRef } from '../models/LocalModel';
import { suscribirCompartido } from './SuscripcionesCompartidas';

// ─── Constantes ───
const HISTORIAL_STOCK_COLLECTION = 'historialStock';

const esMovimientoDeInventario = (data) => data?.tipoMovimiento !== 'autoconsumo';
const USUARIOS_COLLECTION = 'usuarios';

// ─── Caché y enriquecimiento ───
const cacheProveedores = new Map();
const cacheUsuarios = new Map();

async function obtenerDatosProveedor(idProveedor) {
  if (!idProveedor) return null;
  if (cacheProveedores.has(idProveedor)) return cacheProveedores.get(idProveedor);

  const snap = await getDoc(proveedorGlobalDocRef(idProveedor));
  const resultado = snap.exists()
    ? { nombre: snap.data().nombre ?? '', empresa: snap.data().empresa ?? '' }
    : null;

  cacheProveedores.set(idProveedor, resultado);
  return resultado;
}

async function obtenerNombreUsuario(uid) {
  if (!uid) return null;
  if (cacheUsuarios.has(uid)) return cacheUsuarios.get(uid);

  const snap = await getDoc(doc(db, USUARIOS_COLLECTION, uid));
  const nombre = snap.exists() ? (snap.data().nombre ?? null) : null;

  cacheUsuarios.set(uid, nombre);
  return nombre;
}

async function enriquecerMovimiento(movimiento) {
  const [proveedor, usuarioNombre] = await Promise.all([
    obtenerDatosProveedor(movimiento.idProveedor),
    obtenerNombreUsuario(movimiento.usuario),
  ]);

  return {
    ...movimiento,
    proveedorNombre: proveedor?.nombre ?? null,
    proveedorEmpresa: proveedor?.empresa ?? null,
    usuarioNombre,
  };
}

// ─── Conversión de documentos del historial (compartida) ───
async function mapearMovimientos(docs) {
  const base = docs.filter((d) => esMovimientoDeInventario(d.data())).map((d) => ({
    ...HistorialStockModel.fromFirebase(d.id, d.data()),
    ultimaReposicionFecha: d.data().ultimaReposicionFecha ?? null,
    ultimaReposicionVencimiento: d.data().ultimaReposicionVencimiento ?? null,
  }));
  return Promise.all(base.map(enriquecerMovimiento));
}

async function mapearModificaciones(docs) {
  const base = docs.map((d) => {
    const data = d.data();
    return { id: d.id, ...data, cambios: Array.isArray(data.cambios) ? data.cambios : [] };
  });
  return Promise.all(
    base.map(async (m) => ({ ...m, usuarioNombre: await obtenerNombreUsuario(m.usuario) })),
  );
}

// ─── Vencimiento por transferencia ───
export function candidatoDeTransferencia(data) {
  if (!data) return null;
  if (data.vencimientoVigente) {
    return {
      fecha: data.ultimaReposicionFecha ?? null,
      vencimiento: data.ultimaReposicionVencimiento ?? null,
      orden: data.fecha ?? null,
    };
  }
  if (data.ultimaReposicionFecha) {
    return {
      fecha: data.ultimaReposicionFecha,
      vencimiento: data.ultimaReposicionVencimiento ?? null,
      orden: data.ultimaReposicionFecha,
    };
  }
  return null;
}

// ─── Historial de un producto ───
export function suscribirHistorialProductoLocal(local, idProducto, callback, opciones = {}) {
  if (!local || !idProducto) {
    callback([]);
    return () => {};
  }

  const restricciones = [
    where('local', '==', local),
    where('idProducto', '==', idProducto),
    orderBy('fecha', 'desc'),
  ];
  if (opciones.limite) restricciones.push(limit(opciones.limite));
  const q = query(collection(db, HISTORIAL_STOCK_COLLECTION), ...restricciones);

  const unsubscribe = onSnapshot(q, async (snap) => {
    callback(await mapearMovimientos(snap.docs));
  });

  return unsubscribe;
}

// ─── Última reposición ───
export function suscribirUltimaReposicionProducto(local, idProducto, callback) {
  if (!local || !idProducto) {
    callback(null);
    return () => {};
  }

  const col = collection(db, HISTORIAL_STOCK_COLLECTION);
  const ultimoDe = (tipo) => query(
    col,
    where('local', '==', local),
    where('idProducto', '==', idProducto),
    where('tipoMovimiento', '==', tipo),
    orderBy('fecha', 'desc'),
    limit(1),
  );

  const aMillis = (f) => (f && typeof f.toMillis === 'function' ? f.toMillis() : 0);
  let repo;
  let transf;
  let cancelado = false;

  const emitir = async () => {
    if (repo === undefined || transf === undefined) return;

    const candidatos = [];
    if (repo?.fecha) {
      candidatos.push({ fecha: repo.fecha, vencimiento: repo.fechaVencimiento ?? null, orden: repo.fecha });
    }
    const deTransferencia = candidatoDeTransferencia(transf);
    if (deTransferencia) candidatos.push(deTransferencia);
    candidatos.sort((a, b) => aMillis(b.orden) - aMillis(a.orden));
    const mejor = candidatos[0] ?? null;

    const proveedor = await obtenerDatosProveedor(repo?.idProveedor);
    if (cancelado) return;

    callback(mejor ? {
      fecha: mejor.fecha,
      vencimiento: mejor.vencimiento,
      proveedorNombre: proveedor?.nombre ?? null,
      proveedorEmpresa: proveedor?.empresa ?? null,
    } : null);
  };

  const alError = (cual) => (error) => {
    console.error(`[historialStock] Falló la consulta de última ${cual}:`, error);
    if (cual === 'reposicion') repo = null; else transf = null;
    emitir();
  };

  const u1 = onSnapshot(ultimoDe('reposicion'), (snap) => { repo = snap.docs[0]?.data() ?? null; emitir(); }, alError('reposicion'));
  const u2 = onSnapshot(ultimoDe('transferencia'), (snap) => { transf = snap.docs[0]?.data() ?? null; emitir(); }, alError('transferencia'));

  return () => { cancelado = true; u1(); u2(); };
}

// ─── Último proveedor por producto ───
// Escucha compartida: sigue abierta un rato tras cerrar la pantalla (ver SuscripcionesCompartidas)
export function suscribirUltimoProveedorPorProducto(local, callback) {
  if (!local) {
    callback(new Map());
    return () => {};
  }
  return suscribirCompartido(
    `ultimoProveedor:${local}`,
    (emitir) => abrirUltimoProveedorPorProducto(local, emitir),
    callback,
  );
}

function abrirUltimoProveedorPorProducto(local, callback) {
  const col = collection(db, HISTORIAL_STOCK_COLLECTION);
  const aMillis = (f) => (f && typeof f.toMillis === 'function' ? f.toMillis() : Date.now());

  const procesar = (docs) => {
    const porProducto = new Map();
    docs.forEach((d) => {
      const data = d.data();
      if (!data.idProveedor || !data.idProducto) return;
      const orden = aMillis(data.fecha);
      const actual = porProducto.get(data.idProducto);
      if (!actual || orden > actual.orden) {
        porProducto.set(data.idProducto, { idProveedor: data.idProveedor, orden });
      }
    });
    callback(new Map([...porProducto].map(([idProducto, v]) => [idProducto, v.idProveedor])));
  };

  return suscribirConRespaldo({
    etiqueta: 'Último proveedor',
    principal: query(
      col,
      where('local', '==', local),
      where('tipoMovimiento', '==', 'reposicion'),
      orderBy('fecha', 'desc'),
    ),
    respaldo: query(col, where('local', '==', local), where('tipoMovimiento', '==', 'reposicion')),
    preparar: (docs) => docs,
    alRecibir: procesar,
  });
}

// ─── Modificaciones de un producto ───
export function suscribirModificacionesProducto(local, idProducto, callback, opciones = {}) {
  if (!local || !idProducto) {
    callback([]);
    return () => {};
  }

  const restricciones = [orderBy('fecha', 'desc')];
  if (opciones.limite) restricciones.push(limit(opciones.limite));
  const q = query(modificacionesProductoColRef(local, idProducto), ...restricciones);

  return onSnapshot(
    q,
    async (snap) => {
      callback(await mapearModificaciones(snap.docs));
    },
    (error) => {
      console.error('[modificaciones] Falló la consulta del historial de modificaciones:', error);
      callback([]);
    },
  );
}

// ─── Paginación del historial (cabeza en vivo + páginas por cursor) ───
// Los más recientes se escuchan en vivo (VISTA_PREVIA_HISTORIAL + 1 lecturas). Las páginas siguientes
// se piden una sola vez con getDocs + startAfter, de TAMANO_PAGINA_HISTORIAL en TAMANO_PAGINA_HISTORIAL.
// Cada pedido trae un documento de más, solo para saber si quedan más por cargar.
export const VISTA_PREVIA_HISTORIAL = 5;
export const TAMANO_PAGINA_HISTORIAL = 12;

const FUENTES_HISTORIAL = {
  movimientos: {
    consulta: (local, idProducto, ...extra) => query(
      collection(db, HISTORIAL_STOCK_COLLECTION),
      where('local', '==', local),
      where('idProducto', '==', idProducto),
      orderBy('fecha', 'desc'),
      ...extra,
    ),
    mapear: mapearMovimientos,
  },
  modificaciones: {
    consulta: (local, idProducto, ...extra) => query(
      modificacionesProductoColRef(local, idProducto),
      orderBy('fecha', 'desc'),
      ...extra,
    ),
    mapear: mapearModificaciones,
  },
};

function recortarPagina(docs, tamano) {
  const usados = docs.slice(0, tamano);
  return { docs: usados, hayMas: docs.length > tamano, cursor: usados[usados.length - 1] ?? null };
}

// tipo: 'movimientos' | 'modificaciones'
// callback({ items, hayMas, cursor }): `cursor` es el último documento cargado, para pedir la página siguiente
export function suscribirCabezaHistorial(tipo, local, idProducto, callback, onError) {
  if (!local || !idProducto) {
    callback({ items: [], hayMas: false, cursor: null });
    return () => {};
  }

  const { consulta, mapear } = FUENTES_HISTORIAL[tipo];
  let cancelado = false;
  let secuencia = 0;

  const unsubscribe = onSnapshot(
    consulta(local, idProducto, limit(VISTA_PREVIA_HISTORIAL + 1)),
    async (snap) => {
      const miSecuencia = ++secuencia;
      const pagina = recortarPagina(snap.docs, VISTA_PREVIA_HISTORIAL);
      const items = await mapear(pagina.docs);
      if (cancelado || miSecuencia !== secuencia) return;
      callback({ items, hayMas: pagina.hayMas, cursor: pagina.cursor });
    },
    (error) => {
      console.error(`[historial] Falló la consulta de ${tipo}:`, error);
      if (onError) onError(error);
    },
  );

  return () => { cancelado = true; unsubscribe(); };
}

// Pide la página que sigue después de `cursor` (una sola lectura, sin escucha en vivo)
export async function obtenerPaginaHistorial(tipo, local, idProducto, cursor) {
  if (!local || !idProducto || !cursor) return { items: [], hayMas: false, cursor: null };

  const { consulta, mapear } = FUENTES_HISTORIAL[tipo];
  const snap = await getDocs(
    consulta(local, idProducto, startAfter(cursor), limit(TAMANO_PAGINA_HISTORIAL + 1)),
  );
  const pagina = recortarPagina(snap.docs, TAMANO_PAGINA_HISTORIAL);
  return { items: await mapear(pagina.docs), hayMas: pagina.hayMas, cursor: pagina.cursor ?? cursor };
}

// ─── Suscripción con respaldo ───
function suscribirConRespaldo({ etiqueta, principal, respaldo, preparar, alRecibir }) {
  let cancelar = () => {};

  cancelar = onSnapshot(
    principal,
    (snap) => alRecibir(snap.docs),
    (error) => {
      console.error(`[historialStock] Falló la consulta de "${etiqueta}":`, error);
      if (error?.code !== 'failed-precondition') return;

      console.warn(
        `[historialStock] "${etiqueta}" necesita un índice compuesto (el link para crearlo está en el error de arriba). ` +
        'Mientras tanto se usa una consulta de respaldo sin índice.',
      );
      cancelar = onSnapshot(
        respaldo,
        (snap) => alRecibir(preparar(snap.docs)),
        (err) => console.error(`[historialStock] Falló también el respaldo de "${etiqueta}":`, err),
      );
    },
  );

  return () => cancelar();
}

// ─── Próximos vencimientos ───
export function suscribirVencimientosProximos(local, callback) {
  if (!local) {
    callback(new Map());
    return () => {};
  }

  const col = collection(db, HISTORIAL_STOCK_COLLECTION);
  const tipos = ['reposicion', 'transferencia'];

  const aMillis = (f) => (f && typeof f.toMillis === 'function' ? f.toMillis() : Date.now());

  const procesar = (docs) => {
    const porProducto = new Map();
    docs.forEach((d) => {
      const data = d.data();
      let candidato = null;
      if (data.tipoMovimiento === 'reposicion' && data.fechaVencimiento) {
        candidato = { fechaVencimiento: data.fechaVencimiento, fecha: data.fecha ?? null, orden: data.fecha ?? null };
      } else if (data.tipoMovimiento === 'transferencia') {
        const c = candidatoDeTransferencia(data);
        if (c && (c.vencimiento || data.vencimientoVigente)) {
          candidato = { fechaVencimiento: c.vencimiento, fecha: c.fecha, orden: c.orden };
        }
      }
      if (!candidato) return;

      const actual = porProducto.get(data.idProducto);
      if (!actual || aMillis(candidato.orden) > aMillis(actual.orden)) {
        porProducto.set(data.idProducto, candidato);
      }
    });
    callback(porProducto);
  };

  return suscribirConRespaldo({
    etiqueta: 'Por vencer',
    principal: query(
      col,
      where('local', '==', local),
      where('tipoMovimiento', 'in', tipos),
      orderBy('fecha', 'desc'),
      limit(300),
    ),
    respaldo: query(col, where('local', '==', local), where('tipoMovimiento', 'in', tipos)),
    preparar: (docs) => docs,
    alRecibir: procesar,
  });
}

// ─── Movimientos de hoy ───
export function suscribirMovimientosHoy(local, callback) {
  if (!local) {
    callback([]);
    return () => {};
  }

  const ahora = new Date();
  const inicioHoy = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
  const inicioManana = new Date(inicioHoy);
  inicioManana.setDate(inicioManana.getDate() + 1);

  const col = collection(db, HISTORIAL_STOCK_COLLECTION);
  const alRecibir = (docs) => {
    callback(
      docs
        .filter((d) => esMovimientoDeInventario(d.data()))
        .map((d) => HistorialStockModel.fromFirebase(d.id, d.data())),
    );
  };

  return suscribirConRespaldo({
    etiqueta: 'Ingresados hoy',
    principal: query(
      col,
      where('local', '==', local),
      where('fecha', '>=', inicioHoy),
      where('fecha', '<', inicioManana),
      orderBy('fecha', 'desc'),
    ),
    respaldo: query(
      col,
      where('fecha', '>=', inicioHoy),
      where('fecha', '<', inicioManana),
      orderBy('fecha', 'desc'),
    ),
    preparar: (docs) => docs.filter((d) => d.data().local === local),
    alRecibir,
  });
}

// ─── Reporte de inventario (ingresos al sistema) ───
export async function obtenerIngresosPorRango(local, desde, hasta) {
  if (!local || !desde || !hasta) return [];

  const col = collection(db, HISTORIAL_STOCK_COLLECTION);
  const rango = [where('fecha', '>=', desde), where('fecha', '<', hasta), orderBy('fecha', 'asc')];

  let docs;
  try {
    docs = (await getDocs(query(col, where('local', '==', local), ...rango))).docs;
  } catch (error) {
    if (error?.code !== 'failed-precondition') throw error;
    console.warn('[historialStock] Reporte: falta el índice (local Asc, fecha Asc); se usa consulta de respaldo.', error);
    docs = (await getDocs(query(col, ...rango))).docs.filter((d) => d.data().local === local);
  }

  const esIngreso = (data) => {
    if (!esMovimientoDeInventario(data)) return false;
    if (data.tipoMovimiento === 'reposicion' || data.tipoMovimiento === 'devolucion') return true;
    if (data.tipoMovimiento === 'transferencia') return (Number(data.stockNuevo) || 0) > (Number(data.stockAnterior) || 0);
    return false;
  };

  const base = docs.filter((d) => esIngreso(d.data())).map((d) => HistorialStockModel.fromFirebase(d.id, d.data()));
  return Promise.all(base.map(enriquecerMovimiento));
}