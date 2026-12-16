import { signInWithEmailAndPassword, signOut, sendPasswordResetEmail } from 'firebase/auth';
import { doc, getDoc, updateDoc, addDoc, collection, query, where, getDocs } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { obtenerHorarioLocal, LOCAL_POR_DEFECTO } from './LocalControl';
import { normalizarRol, localesDeUsuario, rolTieneTurno } from '../models/authModel';

// ─── Constantes ───
const NODO = 'usuarios';
const NODO_HISTORIAL = 'historialPersonal';

let _ignorarCambioAuth = false;
export const getIgnorarCambioAuth = () => _ignorarCambioAuth;

const ZONA_HORARIA = 'America/Santiago';

// ─── Fecha y hora ───
function obtenerFechaHoraCL() {
  const ahora = new Date();

  const fecha = ahora.toLocaleDateString('en-CA', { timeZone: ZONA_HORARIA });

  const hora = ahora.toLocaleTimeString('es-CL', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: ZONA_HORARIA,
  });

  return `${fecha} ${hora}`;
}

// ─── Utilidades de turno ───
function tipoTurnoKey(turno) {
  return turno === 'noche' ? 'turnoNoche' : 'turnoDia';
}

function estaDentroDelTurno(turno, horarioLocal) {
  if (!horarioLocal) return true;

  const turnoModel = horarioLocal.getTurno(tipoTurnoKey(turno));
  if (!turnoModel) return true;

  const ahora = new Date();
  const partes = new Intl.DateTimeFormat('en-GB', { timeZone: ZONA_HORARIA, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ahora);
  const minutosActuales = Number(partes.find((parte) => parte.type === 'hour')?.value || 0) * 60 + Number(partes.find((parte) => parte.type === 'minute')?.value || 0);
  const inicio = turnoModel.inicioEnMinutos();
  const fin = turnoModel.finEnMinutos();

  if (turnoModel.cruzaMedianoche()) {
    return minutosActuales >= inicio || minutosActuales < fin;
  }
  return minutosActuales >= inicio && minutosActuales < fin;
}

// ─── Roles ───
function esAdministrador(datos) {
  return ['admin', 'supervisor'].includes(normalizarRol(datos?.rol));
}

function estaExentoDeRestriccionTurno(datos) {
  return esAdministrador(datos) || normalizarRol(datos?.rol) === 'cocinero';
}

// ─── Inicio de sesión ───
export async function loginEmpleado(email, password) {
  const credencial = await signInWithEmailAndPassword(auth, email, password);
  const uid = credencial.user.uid;

  const usuarioRef = doc(db, NODO, uid);
  const snap = await getDoc(usuarioRef);
  if (!snap.exists()) {
    _ignorarCambioAuth = true;
    await signOut(auth);
    _ignorarCambioAuth = false;
    throw new Error('Empleado no encontrado en la base de datos.');
  }
  const datos = snap.data();

  if (datos.activo === false) {
    _ignorarCambioAuth = true;
    await signOut(auth);
    _ignorarCambioAuth = false;
    throw new Error('Tu cuenta se encuentra deshabilitada.');
  }

  if (!credencial.user.emailVerified) {
    _ignorarCambioAuth = true;
    await signOut(auth);
    _ignorarCambioAuth = false;
    await sendPasswordResetEmail(auth, email);
    throw new Error('EMAIL_NO_VERIFICADO');
  }

  const restriccionHorario = datos.restriccionHorario ?? rolTieneTurno(datos.rol);
  const turno = datos.turno || (restriccionHorario ? 'dia' : null);
  if (restriccionHorario && !estaExentoDeRestriccionTurno(datos)) {
    const nombreLocal = localesDeUsuario(datos)[0] ?? LOCAL_POR_DEFECTO;
    const horario = await obtenerHorarioLocal(nombreLocal);

    if (!estaDentroDelTurno(turno, horario)) {
      const turnoModel = horario.getTurno(tipoTurnoKey(turno));
      _ignorarCambioAuth = true;
      await signOut(auth);
      _ignorarCambioAuth = false;
      throw new Error(
        `No puedes iniciar sesión. Tu turno es de ${turnoModel.hora_inicio} a ${turnoModel.hora_fin}.`
      );
    }
  }

  await addDoc(collection(db, NODO_HISTORIAL), {
    empleadoId: uid,
    entrada:    obtenerFechaHoraCL(),
    salida:     null,
    turno:      datos.turno ?? 'dia',
  });

  await updateDoc(usuarioRef, {
    sesionActiva:   true,
    ultimaConexion: new Date().toISOString(),
  });

  return { uid, ...datos };
}

// ─── Cierre de sesión ───
export async function logoutEmpleado(perfilId) {
  const uid = perfilId || auth.currentUser?.uid;

  if (uid) {
    const qHistorial = query(collection(db, NODO_HISTORIAL), where('empleadoId', '==', uid));
    const histSnap = await getDocs(qHistorial);
    let keyPendiente = null;
    histSnap.forEach(docSnap => {
      const val = docSnap.data();
      if (!val.salida) keyPendiente = docSnap.id;
    });
    if (keyPendiente) {
      await updateDoc(doc(db, NODO_HISTORIAL, keyPendiente), {
        salida: obtenerFechaHoraCL(),
      });
    }

    await updateDoc(doc(db, NODO, uid), {
      sesionActiva: false,
    });
  }

  await signOut(auth);
}

// ─── Presencia ───
// perfilId es el documento de la persona en `usuarios`; en cuentas antiguas no coincide con el uid.
export async function actualizarPresencia(perfilId) {
  if (!auth.currentUser) return;
  try {
    await updateDoc(doc(db, NODO, perfilId || auth.currentUser.uid), {
      ultimaConexion: new Date().toISOString(),
    });
  } catch (_) {
  }
}
