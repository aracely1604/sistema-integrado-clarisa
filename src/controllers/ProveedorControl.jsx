import {
  doc, setDoc, getDoc, getDocs, updateDoc,
  onSnapshot, collectionGroup,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  ProveedorModel, validarProveedorGlobal, validarDatosContacto, validarDias, limpiarTelefono, detectarDuplicados,
} from '../models/ProveedorModel';
import {
  proveedoresColRef, proveedorAsignadoDocRef, proveedorGlobalDocRef, proveedorGlobalColRef,
} from '../models/LocalModel';
import { suscribirCompartido, leerCompartido } from './SuscripcionesCompartidas';

// ─── Errores ───
class ProveedorInvalidoError extends Error {
  constructor(errores) {
    super('Datos de proveedor inválidos');
    this.errores = errores;
  }
}

// ─── Escuchas compartidas ───
// Cada colección se escucha UNA sola vez y se reparte entre todos los consumidores; sigue abierta un
// rato tras cerrar la pantalla (ver SuscripcionesCompartidas). Así, abrir otro modal no vuelve a leer
// todos los proveedores.
function mapaDeDocs(snap) {
  const mapa = new Map();
  snap.forEach((docSnap) => mapa.set(docSnap.id, docSnap.data()));
  return mapa;
}

// Map<idProveedor, datos> de todos los proveedores globales
function suscribirMapaProveedoresGlobales(callback) {
  return suscribirCompartido('proveedoresGlobales', (emitir) => (
    onSnapshot(proveedorGlobalColRef(), (snap) => emitir(mapaDeDocs(snap)))
  ), callback);
}

// Map<idProveedor, asignación> de un local
function suscribirMapaAsignacionesLocal(local, callback) {
  return suscribirCompartido(`asignacionesLocal:${local}`, (emitir) => (
    onSnapshot(proveedoresColRef(local), (snap) => emitir(mapaDeDocs(snap)))
  ), callback);
}

// Map<local, Map<idProveedor, asignación>> de todos los locales
function suscribirMapaAsignacionesTodas(callback) {
  return suscribirCompartido('asignacionesTodas', (emitir) => (
    onSnapshot(collectionGroup(db, 'proveedores'), (snap) => {
      const porLocal = new Map();
      snap.forEach((docSnap) => {
        const local = docSnap.ref.parent.parent.id;
        if (!porLocal.has(local)) porLocal.set(local, new Map());
        porLocal.get(local).set(docSnap.id, docSnap.data());
      });
      emitir(porLocal);
    })
  ), callback);
}

// ─── Proveedores globales ───
export async function crearProveedorGlobal({ nombre, empresa, telefono }) {
  const errores = validarProveedorGlobal({ nombre, empresa, telefono });
  if (Object.keys(errores).length > 0) throw new ProveedorInvalidoError(errores);

  // Empresa y teléfono no pueden repetirse entre proveedores
  const duplicados = detectarDuplicados(await obtenerProveedoresGlobales(), { empresa, telefono });
  if (Object.keys(duplicados).length > 0) throw new ProveedorInvalidoError(duplicados);

  const nuevoRef = doc(proveedorGlobalColRef());
  const id = nuevoRef.id;
  const datos = { nombre: nombre.trim(), empresa: empresa.trim(), telefono: limpiarTelefono(telefono) };
  await setDoc(nuevoRef, datos);

  return { id, ...datos };
}

export async function actualizarProveedorGlobal(id, { nombre, telefono }) {
  const errores = validarDatosContacto({ nombre, telefono });
  if (Object.keys(errores).length > 0) throw new ProveedorInvalidoError(errores);

  // El teléfono tampoco puede coincidir con el de otro proveedor (la empresa no se edita)
  const duplicados = detectarDuplicados(await obtenerProveedoresGlobales(), { telefono }, id);
  if (Object.keys(duplicados).length > 0) throw new ProveedorInvalidoError(duplicados);

  await updateDoc(proveedorGlobalDocRef(id), {
    nombre: nombre.trim(),
    telefono: limpiarTelefono(telefono),
  });
}

export async function obtenerProveedoresGlobales() {
  // Si el catálogo ya se está escuchando en vivo se usa esa copia (0 lecturas)
  const compartido = leerCompartido('proveedoresGlobales');
  if (compartido) return [...compartido.valor].map(([id, datos]) => ({ id, ...datos }));

  const snap = await getDocs(proveedorGlobalColRef());
  return snap.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }));
}

async function obtenerIdsAsignadosLocal(local) {
  const compartido = leerCompartido(`asignacionesLocal:${local}`);
  if (compartido) return [...compartido.valor.keys()];

  const snap = await getDocs(proveedoresColRef(local));
  return snap.docs.map(d => d.id);
}

export function suscribirProveedoresGlobales(callback) {
  return suscribirMapaProveedoresGlobales((mapa) => {
    callback([...mapa].map(([id, datos]) => ({ id, ...datos })));
  });
}

// ─── Proveedores disponibles por local ───
export async function obtenerProveedoresGlobalesDisponibles(local) {
  const [globales, idsAsignados] = await Promise.all([
    obtenerProveedoresGlobales(),
    obtenerIdsAsignadosLocal(local),
  ]);
  if (globales.length === 0) return [];

  const yaAsignados = new Set(idsAsignados);
  return globales.filter(proveedor => !yaAsignados.has(proveedor.id));
}

// ─── Asignación a locales ───
export async function asignarProveedorExistenteALocal(local, id, dias, activo = true) {
  if (!validarDias(dias)) {
    throw new ProveedorInvalidoError({ dias: 'Selecciona al menos un día de visita' });
  }
  const proveedorTemp = new ProveedorModel({ id, dias, activo });
  await setDoc(proveedorAsignadoDocRef(local, id), proveedorTemp.toFirebaseAsignacion(), { merge: true });
}

export async function actualizarDiasProveedorLocal(local, id, dias) {
  if (!validarDias(dias)) {
    throw new ProveedorInvalidoError({ dias: 'Selecciona al menos un día de visita' });
  }
  const proveedorTemp = new ProveedorModel({ id, dias });
  await updateDoc(proveedorAsignadoDocRef(local, id), { dias: proveedorTemp.toFirebaseAsignacion().dias });
}

export async function cambiarEstadoProveedor(local, id, activo) {
  await updateDoc(proveedorAsignadoDocRef(local, id), { activo });
}

// ─── Proveedores por local ───
export async function obtenerProveedoresPorLocal(local) {
  const asignSnap = await getDocs(proveedoresColRef(local));
  if (asignSnap.empty) return [];

  const entradas = asignSnap.docs.map(docSnap => ({ id: docSnap.id, asignacion: docSnap.data() }));

  const datosProveedores = await Promise.all(
    entradas.map(({ id }) => getDoc(proveedorGlobalDocRef(id)))
  );

  return entradas.map(({ id, asignacion }, i) => {
    const datosProveedor = datosProveedores[i].exists() ? datosProveedores[i].data() : {};
    return ProveedorModel.fromFirebase(local, id, datosProveedor, asignacion);
  });
}

export function suscribirProveedoresPorLocal(local, callback) {
  let ultimasAsignaciones = null;
  let ultimosProveedores = null;

  const recalcular = () => {
    if (ultimasAsignaciones === null || ultimosProveedores === null) return;
    const lista = [...ultimasAsignaciones].map(([id, asignacion]) =>
      ProveedorModel.fromFirebase(local, id, ultimosProveedores.get(id) ?? {}, asignacion)
    );
    callback(lista);
  };

  const unsubAsign = suscribirMapaAsignacionesLocal(local, (mapa) => {
    ultimasAsignaciones = mapa;
    recalcular();
  });

  const unsubProv = suscribirMapaProveedoresGlobales((mapa) => {
    ultimosProveedores = mapa;
    recalcular();
  });

  return () => {
    unsubAsign();
    unsubProv();
  };
}

// ─── Todos los proveedores asignados ───
export function suscribirProveedores(callback) {
  let ultimasAsignaciones = null;
  let ultimosProveedores = null;

  const recalcular = () => {
    if (ultimasAsignaciones === null || ultimosProveedores === null) return;
    const lista = [];
    ultimasAsignaciones.forEach((asignaciones, local) => {
      asignaciones.forEach((asignacion, id) => {
        lista.push(ProveedorModel.fromFirebase(local, id, ultimosProveedores.get(id) ?? {}, asignacion));
      });
    });
    callback(lista);
  };

  const unsubAsign = suscribirMapaAsignacionesTodas((mapa) => {
    ultimasAsignaciones = mapa;
    recalcular();
  });

  const unsubProv = suscribirMapaProveedoresGlobales((mapa) => {
    ultimosProveedores = mapa;
    recalcular();
  });

  return () => {
    unsubAsign();
    unsubProv();
  };
}