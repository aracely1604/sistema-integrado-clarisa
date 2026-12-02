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

// ─── Errores ───
class ProveedorInvalidoError extends Error {
  constructor(errores) {
    super('Datos de proveedor inválidos');
    this.errores = errores;
  }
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
  const snap = await getDocs(proveedorGlobalColRef());
  return snap.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }));
}

export function suscribirProveedoresGlobales(callback) {
  return onSnapshot(proveedorGlobalColRef(), (snap) => {
    callback(snap.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() })));
  });
}

// ─── Proveedores disponibles por local ───
export async function obtenerProveedoresGlobalesDisponibles(local) {
  const [globalSnap, asignSnap] = await Promise.all([
    getDocs(proveedorGlobalColRef()),
    getDocs(proveedoresColRef(local)),
  ]);
  if (globalSnap.empty) return [];

  const yaAsignados = new Set(asignSnap.docs.map(d => d.id));
  return globalSnap.docs
    .filter(docSnap => !yaAsignados.has(docSnap.id))
    .map(docSnap => ({ id: docSnap.id, ...docSnap.data() }));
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
    const lista = Object.entries(ultimasAsignaciones).map(([id, asignacion]) =>
      ProveedorModel.fromFirebase(local, id, ultimosProveedores[id] ?? {}, asignacion)
    );
    callback(lista);
  };

  const unsubAsign = onSnapshot(proveedoresColRef(local), (snap) => {
    const mapa = {};
    snap.forEach(docSnap => { mapa[docSnap.id] = docSnap.data(); });
    ultimasAsignaciones = mapa;
    recalcular();
  });

  const unsubProv = onSnapshot(proveedorGlobalColRef(), (snap) => {
    const mapa = {};
    snap.forEach(docSnap => { mapa[docSnap.id] = docSnap.data(); });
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
    Object.entries(ultimasAsignaciones).forEach(([local, asignaciones]) => {
      Object.entries(asignaciones).forEach(([id, asignacion]) => {
        lista.push(ProveedorModel.fromFirebase(local, id, ultimosProveedores[id] ?? {}, asignacion));
      });
    });
    callback(lista);
  };

  const unsubAsign = onSnapshot(collectionGroup(db, 'proveedores'), (snap) => {
    const porLocal = {};
    snap.forEach(docSnap => {
      const local = docSnap.ref.parent.parent.id;
      if (!porLocal[local]) porLocal[local] = {};
      porLocal[local][docSnap.id] = docSnap.data();
    });
    ultimasAsignaciones = porLocal;
    recalcular();
  });

  const unsubProv = onSnapshot(proveedorGlobalColRef(), (snap) => {
    const mapa = {};
    snap.forEach(docSnap => { mapa[docSnap.id] = docSnap.data(); });
    ultimosProveedores = mapa;
    recalcular();
  });

  return () => {
    unsubAsign();
    unsubProv();
  };
}