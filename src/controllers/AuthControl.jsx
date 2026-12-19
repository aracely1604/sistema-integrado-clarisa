import { signInWithEmailAndPassword, signOut, sendEmailVerification, sendPasswordResetEmail } from 'firebase/auth';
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
  return ['administrador', 'supervisor'].includes(normalizarRol(datos?.rol));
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

// ─── Verificación de correo ───
// Envía el enlace de verificación. Solo se puede enviar a la cuenta que acaba de identificarse.
export async function enviarVerificacionCorreo(firebaseUser) {
  auth.languageCode = 'es';
  await sendEmailVerification(firebaseUser);
}

// ─── Sesión actual ───
// La fija AuthContext. `ultimaConexion` es la última señal de la sesión anterior, leída antes de
// que esta sesión empiece a renovarla. `turno` es el resultado de estadoTurno.
let sesionActual = { id: null, ultimaConexion: null, turno: null };

export function fijarSesionActual(id, ultimaConexion = null) {
  sesionActual = { id, ultimaConexion, turno: null };
}

export function fijarTurnoActual(turno) {
  sesionActual.turno = turno;
}

export function ultimaConexionPrevia(id) {
  return sesionActual.id === id ? sesionActual.ultimaConexion : null;
}

// ─── Cierre de sesión ───
// Registra la salida (hora y motivo) en historialPersonal y marca sesionActiva: false.
async function registrarSalidaDeSesion(id, { motivo, fecha, turno }) {
  const pendientes = await getDocs(query(
    collection(db, NODO_HISTORIAL), where('empleadoId', '==', id), where('salida', '==', null),
  ));
  const salida = obtenerFechaHoraCL(fecha);
  const usoTiempoExtra = turno?.extra > 0 && fecha.getTime() > turno.finNormal;

  await Promise.all([
    ...pendientes.docs.map((registro) => {
      const entrada = registro.data().entrada ?? '';
      return updateDoc(registro.ref, {
        salida: salida >= entrada ? salida : entrada,
        motivoSalida: motivo,
        cierreAutomatico: motivo !== 'manual',
        ...(usoTiempoExtra ? {
          minutosExtra: turno.extra,
          extraAprobadoPor: turno.solicitud?.respondidoPor ?? null,
        } : {}),
      });
    }),
    updateDoc(doc(db, NODO, id), { sesionActiva: false }),
  ]);
}

// motivo: clave de MOTIVOS_SALIDA. fecha: hora de salida (por defecto, ahora).
export async function logoutEmpleado(perfilId, { motivo = 'manual', fecha = null, turno = sesionActual.turno } = {}) {
  if (!auth.currentUser) return;
  const id = perfilId || sesionActual.id || auth.currentUser.uid;
  const fechaSalida = fecha && !Number.isNaN(new Date(fecha).getTime()) ? new Date(fecha) : new Date();

  try {
    // Sin conexión las escrituras quedan en espera: no se retiene a la persona más de 5 s.
    await Promise.race([
      registrarSalidaDeSesion(id, { motivo, fecha: fechaSalida, turno }),
      new Promise((resolver) => setTimeout(resolver, 5 * 1000)),
    ]);
  } catch (error) {
    console.error('No se pudo registrar la salida:', error);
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
