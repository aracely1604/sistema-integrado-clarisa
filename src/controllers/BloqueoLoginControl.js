// ─── Bloqueo de cuenta por intentos fallidos (HU-51) ─────────────────────────
// Cada correo tiene un documento en `bloqueosLogin/{correo}` con sus intentos fallidos.
// El bloqueo no vence con el tiempo. Se quita de dos formas:
//   1. El Administrador desbloquea la cuenta desde la ficha del usuario.
//   2. La persona cambia su contraseña (se comprueba con la fecha que guarda Firebase Auth).
// Si Firestore no permite guardar el intento, se usa un respaldo en este navegador.
import { deleteApp, initializeApp } from 'firebase/app';
import { inMemoryPersistence, initializeAuth, signInWithEmailAndPassword } from 'firebase/auth';
import {
  deleteDoc, doc, getDocFromServer, onSnapshot, runTransaction, serverTimestamp,
} from 'firebase/firestore';
import { db, firebaseConfig } from '../firebase';

export const MAX_INTENTOS = 5; // el error siguiente (el 6.º) bloquea la cuenta

const COLECCION = 'bloqueosLogin';
const SIN_FALLOS = { fallidos: 0, bloqueado: false, bloqueadoEn: 0 };

// Errores que significan "correo o contraseña incorrectos". Los de red no cuentan como intento.
const ERRORES_DE_CREDENCIALES = [
  'auth/invalid-credential', 'auth/invalid-login-credentials', 'auth/wrong-password', 'auth/user-not-found',
];
export const esErrorDeCredenciales = (error) => ERRORES_DE_CREDENCIALES.includes(error?.code);

export const normalizarCorreo = (correo) => String(correo ?? '').trim().toLowerCase();
export const correoValido = (correo) => /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(normalizarCorreo(correo));

const refBloqueo = (correo) => doc(db, COLECCION, normalizarCorreo(correo));

function leerDatos(datos) {
  return {
    fallidos: Number(datos?.fallidos) || 0,
    bloqueado: datos?.bloqueado === true,
    bloqueadoEn: datos?.bloqueadoEn?.toMillis?.() ?? (Number(datos?.bloqueadoEn) || 0),
  };
}

// ─── Respaldo en este navegador ───
const claveLocal = (correo) => `login-bloqueo:${normalizarCorreo(correo)}`;

function leerLocal(correo) {
  try {
    return leerDatos(JSON.parse(localStorage.getItem(claveLocal(correo))));
  } catch {
    return SIN_FALLOS;
  }
}

const borrarLocal = (correo) => localStorage.removeItem(claveLocal(correo));

function registrarFalloLocal(correo) {
  const actual = leerLocal(correo);
  if (actual.bloqueado) return actual;
  const fallidos = actual.fallidos + 1;
  const bloqueado = fallidos > MAX_INTENTOS;
  const nuevo = { fallidos, bloqueado, bloqueadoEn: bloqueado ? Date.now() : 0 };
  localStorage.setItem(claveLocal(correo), JSON.stringify(nuevo));
  return nuevo;
}

// ─── Estado de un correo ───
export async function obtenerBloqueo(correo) {
  try {
    const snap = await getDocFromServer(refBloqueo(correo));
    if (snap.exists()) return leerDatos(snap.data());
    // El servidor respondió que no hay bloqueo: un respaldo antiguo de este navegador ya no vale.
    borrarLocal(correo);
    return SIN_FALLOS;
  } catch (error) {
    console.warn('[bloqueoLogin] No se pudo leer el bloqueo; se usa el respaldo local.', error);
    return leerLocal(correo);
  }
}

// Suma un intento fallido y devuelve el estado resultante.
export async function registrarIntentoFallido(correo) {
  const id = normalizarCorreo(correo);
  try {
    const resultado = await runTransaction(db, async (tx) => {
      const ref = refBloqueo(id);
      const snap = await tx.get(ref);
      const actual = snap.exists() ? leerDatos(snap.data()) : SIN_FALLOS;
      if (actual.bloqueado) return actual;

      const fallidos = actual.fallidos + 1;
      const bloqueado = fallidos > MAX_INTENTOS;
      tx.set(ref, {
        correo: id,
        fallidos,
        bloqueado,
        bloqueadoEn: bloqueado ? serverTimestamp() : null,
        actualizadoEn: serverTimestamp(),
      });
      return { fallidos, bloqueado, bloqueadoEn: bloqueado ? Date.now() : 0 };
    });
    borrarLocal(id);
    return resultado;
  } catch (error) {
    console.warn('[bloqueoLogin] No se pudo guardar el intento en Firestore; se usa el respaldo local.', error);
    return registrarFalloLocal(id);
  }
}

// Deja el conteo en cero: ingreso correcto o desbloqueo del Administrador.
export async function quitarBloqueo(correo) {
  await deleteDoc(refBloqueo(correo));
  borrarLocal(correo);
}

// Avisa en vivo si un correo está bloqueado. Solo considera datos confirmados por el servidor.
export function suscribirBloqueo(correo, callback) {
  if (!correoValido(correo)) return () => {};
  return onSnapshot(
    refBloqueo(correo),
    { includeMetadataChanges: true },
    (snap) => {
      if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
      callback(snap.exists() ? leerDatos(snap.data()) : SIN_FALLOS);
    },
    (error) => console.warn('[bloqueoLogin] No se pudo escuchar el bloqueo:', error),
  );
}

// ─── Desbloqueo por cambio de contraseña ───
// Comprueba, sin iniciar la sesión principal, que la contraseña sea correcta y que se haya
// cambiado DESPUÉS del bloqueo. Con la contraseña antigua la cuenta sigue bloqueada.
export async function contrasenaCambiadaTrasBloqueo(correo, contrasena, bloqueadoEn) {
  const appTemporal = initializeApp(firebaseConfig, `verificar-bloqueo-${Date.now()}`);
  try {
    const authTemporal = initializeAuth(appTemporal, { persistence: inMemoryPersistence });
    const { user } = await signInWithEmailAndPassword(authTemporal, normalizarCorreo(correo), contrasena);
    const idToken = await user.getIdToken();
    const respuesta = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${firebaseConfig.apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      },
    );
    if (!respuesta.ok) throw new Error('No se pudo comprobar el cambio de contraseña.');
    const datos = await respuesta.json();
    return Number(datos.users?.[0]?.passwordUpdatedAt || 0) > bloqueadoEn;
  } catch (error) {
    if (esErrorDeCredenciales(error)) return false;
    throw error;
  } finally {
    await deleteApp(appTemporal);
  }
}
