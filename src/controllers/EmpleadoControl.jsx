import {
  collection, doc, addDoc, setDoc, updateDoc, getDoc, getDocs,
  onSnapshot, query, where, limit,
} from 'firebase/firestore';
import { createUserWithEmailAndPassword, sendPasswordResetEmail, getAuth } from 'firebase/auth';
import { initializeApp, deleteApp } from 'firebase/app';
import { auth, db, firebaseConfig } from '../firebase';
import { EmpleadoModel } from '../models/EmpleadoModel';
import { normalizarRol, puedeAsignarRol, normalizarRut } from '../models/authModel';

// ─── Constantes ───
const NODO = 'usuarios';
const NODO_HISTORIAL = 'historialPersonal';
const ZONA_HORARIA = 'America/Santiago';

// ─── Fecha y hora ───
function obtenerFechaHoraCL(ahora = new Date()) {
  const fecha = ahora.toLocaleDateString('en-CA', { timeZone: ZONA_HORARIA });
  const hora = ahora.toLocaleTimeString('es-CL', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: ZONA_HORARIA,
  });

  return `${fecha} ${hora}`;
}

// ─── Referencias ───
function empleadoDocRef(id) {
  return doc(db, NODO, id);
}

function empleadosColRef() {
  return collection(db, NODO);
}

function historialColRef() {
  return collection(db, NODO_HISTORIAL);
}

// ─── Búsqueda de usuarios ───
async function buscarDocumentoUsuario(sesion) {
  const posiblesIds = [sesion.uid, sesion.rut].filter(Boolean);

  for (const id of posiblesIds) {
    const referencia = empleadoDocRef(id);
    const resultado = await getDoc(referencia);
    if (resultado.exists()) return referencia;
  }

  const emailSesion = sesion.email ?? sesion.user;
  const filtros = [
    ['rut', sesion.rut],
    ['uid', sesion.uid],
    ['email', emailSesion],
  ].filter(([, valor]) => Boolean(valor));

  for (const [campo, valor] of filtros) {
    const consulta = query(empleadosColRef(), where(campo, '==', valor), limit(1));
    const resultado = await getDocs(consulta);
    if (!resultado.empty) return resultado.docs[0].ref;
  }

  return null;
}

// ─── Duplicados ───
async function buscarDuplicados(rut, email) {
  const rutNorm   = normalizarRut(rut);
  const emailNorm = email.trim().toLowerCase();
  let rutDuplicado   = false;
  let emailDuplicado = false;

  const [snap, solicitudes] = await Promise.all([
    getDocs(empleadosColRef()),
    getDocs(collection(db, 'solicitudesUsuarios')),
  ]);
  [...snap.docs, ...solicitudes.docs].forEach(docSnap => {
    const val = docSnap.data();
    const emailExistente = String(val.email || val.correo || (String(val.user || '').includes('@') ? val.user : '')).trim().toLowerCase();
    if (normalizarRut(val.rut) === rutNorm) rutDuplicado = true;
    if (emailExistente === emailNorm) emailDuplicado = true;
  });

  return { rutDuplicado, emailDuplicado };
}

// ─── CRUD ───
export async function verificarDuplicadosEmpleado(rut, email) {
  try {
    const { rutDuplicado, emailDuplicado } = await buscarDuplicados(rut, email);
    return { rut: rutDuplicado, email: emailDuplicado };
  } catch (err) {
    console.error('Error al verificar duplicados:', err);
    return { rut: false, email: false, error: true };
  }
}

export async function crearEmpleado(datosFormulario, passwordTemporal, rolSesion) {
  if (rolSesion !== undefined && !puedeAsignarRol(rolSesion, datosFormulario.rol)) {
    throw new Error('ROL_NO_PERMITIDO');
  }
  const { rutDuplicado, emailDuplicado } = await buscarDuplicados(datosFormulario.rut, datosFormulario.email);
  if (rutDuplicado && emailDuplicado) {
    throw new Error('RUT_Y_EMAIL_DUPLICADO');
  } else if (rutDuplicado) {
    throw new Error('El RUT ya está registrado.');
  } else if (emailDuplicado) {
    throw new Error('El correo electrónico ya está registrado.');
  }
  const appSecundaria = initializeApp(firebaseConfig, `crear-empleado-${Date.now()}`);
  const authSecundaria = getAuth(appSecundaria);
  const credencial = await createUserWithEmailAndPassword(
    authSecundaria,
    datosFormulario.email,
    passwordTemporal,
  );
  const uid = credencial.user.uid;
  await deleteApp(appSecundaria);

  await sendPasswordResetEmail(auth, datosFormulario.email);

  const empleado = new EmpleadoModel({ ...datosFormulario, id: uid });
  await setDoc(empleadoDocRef(uid), empleado.toFirebase());

  return uid;
}

export async function actualizarEmpleado(firebaseKey, datosFormulario, rolSesion, soloCampos = null) {
  if (rolSesion !== undefined) {
    const actual = await getDoc(empleadoDocRef(firebaseKey));
    const rolActual = normalizarRol(actual.data()?.rol);
    if (normalizarRol(datosFormulario.rol) !== rolActual && !puedeAsignarRol(rolSesion, datosFormulario.rol)) {
      throw new Error('ROL_NO_PERMITIDO');
    }
  }
  const empleado = new EmpleadoModel(datosFormulario);
  const { sesionActiva, ultimaConexion, ...completo } = empleado.toFirebase();
  const payload = soloCampos
    ? Object.fromEntries(
        [...soloCampos, 'actualizadoEn'].filter((campo) => campo in completo).map((campo) => [campo, completo[campo]]),
      )
    : completo;

  await updateDoc(empleadoDocRef(firebaseKey), payload);
}

export async function actualizarMiPerfil(sesion, datosFormulario) {
  const referenciaUsuario = await buscarDocumentoUsuario(sesion);
  if (!referenciaUsuario) {
    throw new Error('USUARIO_NO_ENCONTRADO');
  }

  const empleado = new EmpleadoModel({
    ...sesion,
    ...datosFormulario,
    id: referenciaUsuario.id,
  });
  const payload = empleado.toFirebase();

  await updateDoc(referenciaUsuario, payload);

  return payload;
}

export async function toggleActivoEmpleado(firebaseKey, nuevoEstado) {
  await updateDoc(empleadoDocRef(firebaseKey), {
    activo: nuevoEstado,
  });
}

// ─── Lectura ───
export function suscribirPersonal(callback) {
  return onSnapshot(empleadosColRef(), (snap) => {
    const empleados = snap.docs.map(docSnap =>
      EmpleadoModel.fromFirebase(docSnap.id, docSnap.data())
    );
    callback(empleados);
  });
}

// ─── Historial de sesiones ───
export async function registrarEntrada(firebaseKey, turno) {
  await addDoc(historialColRef(), {
    empleadoId: firebaseKey,
    entrada:    obtenerFechaHoraCL(),
    salida:     null,
    turno,
  });

  await updateDoc(empleadoDocRef(firebaseKey), {
    sesionActiva:   true,
    ultimaConexion: new Date().toISOString(),
  });
}

export async function registrarSalida(firebaseKey) {
  const qHistorial = query(historialColRef(), where('empleadoId', '==', firebaseKey));
  const snap = await getDocs(qHistorial);
  if (snap.empty) return;

  let keyPendiente = null;
  snap.forEach(docSnap => {
    const val = docSnap.data();
    if (!val.salida) keyPendiente = docSnap.id;
  });
  if (!keyPendiente) return;

  await updateDoc(doc(db, NODO_HISTORIAL, keyPendiente), {
    salida: obtenerFechaHoraCL(),
  });
}

export async function cerrarRegistrosPendientes(firebaseKey, ultimaConexion = null) {
  const snap = await getDocs(query(historialColRef(), where('empleadoId', '==', firebaseKey)));
  const fecha = ultimaConexion ? new Date(ultimaConexion) : null;
  const ultimaPresencia = fecha && !Number.isNaN(fecha.getTime()) ? obtenerFechaHoraCL(fecha) : null;

  const pendientes = snap.docs.filter((docSnap) => !docSnap.data().salida);
  await Promise.all(pendientes.map((docSnap) => {
    const entrada = docSnap.data().entrada ?? '';
    const salida = ultimaPresencia && ultimaPresencia >= entrada
      ? ultimaPresencia
      : (entrada || obtenerFechaHoraCL());
    return updateDoc(docSnap.ref, { salida, cierreAutomatico: true, motivoSalida: 'sin_conexion' });
  }));
}

export async function iniciarRegistroSesion(firebaseKey, turno, ultimaConexion = null) {
  await cerrarRegistrosPendientes(firebaseKey, ultimaConexion);
  await registrarEntrada(firebaseKey, turno);
}

export async function obtenerHistorialEmpleado(firebaseKey) {
  const qHistorial = query(historialColRef(), where('empleadoId', '==', firebaseKey));
  const snap = await getDocs(qHistorial);
  if (snap.empty) return [];

  return snap.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }));
}

export function suscribirHistorialEmpleado(firebaseKey, callback) {
  const qHistorial = query(historialColRef(), where('empleadoId', '==', firebaseKey));

  return onSnapshot(qHistorial, (snap) => {
    const historial = snap.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }));
    callback(historial);
  });
}
