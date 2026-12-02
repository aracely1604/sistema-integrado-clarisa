import { GoogleAuthProvider, signInWithPopup, signOut, sendPasswordResetEmail } from 'firebase/auth';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { loginEmpleado, logoutEmpleado } from './AuthControl';
import { EmpleadoModel } from '../models/EmpleadoModel';

// ─── Inicio de sesión con correo ───
export async function loginUsuario(email, password) {
  if (!email.trim())  throw new Error('Ingresa tu correo electrónico.');
  if (!password)      throw new Error('Ingresa tu contraseña.');

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email.trim())) throw new Error('El correo no tiene un formato válido.');

  try {
    const datos = await loginEmpleado(email.trim(), password);
    return EmpleadoModel.fromFirebase(datos.uid, datos);
  } catch (err) {
    throw new Error(traducirError(err));
  }
}

// ─── Inicio de sesión con Google ───
export async function loginConGoogle() {
  let credencial;
  try {
    const provider = new GoogleAuthProvider();
    credencial = await signInWithPopup(auth, provider);
  } catch (err) {
    throw new Error(traducirError(err));
  }

  const email = credencial.user.email;

  try {
    const existe = await existeUsuarioConEmail('usuarios', email);

    if (!existe) {
      await signOut(auth);
      throw new Error('No existe una cuenta registrada con ese correo. Contacta a un administrador.');
    }

    return credencial.user;
  } catch (err) {
    if (err.message?.includes('No existe una cuenta registrada')) throw err;
    await signOut(auth).catch(() => {});
    throw new Error('No se pudo verificar la cuenta. Intenta de nuevo.');
  }
}

// ─── Búsqueda de usuario ───
async function existeUsuarioConEmail(coleccion, email) {
  const q = query(collection(db, coleccion), where('email', '==', email));
  const snap = await getDocs(q);
  return !snap.empty;
}

// ─── Restablecer contraseña ───
export async function restablecerContrasena(email) {
  if (!email.trim()) throw new Error('Ingresa tu correo electrónico para restablecer la contraseña.');

  try {
    await sendPasswordResetEmail(auth, email.trim().toLowerCase());
  } catch (err) {
    throw new Error(traducirError(err));
  }
}

// ─── Cierre de sesión ───
export async function cerrarSesion() {
  try {
    await logoutEmpleado();
  } catch (err) {
    throw new Error('No se pudo cerrar la sesión. Intenta de nuevo.');
  }
}

// ─── Traducción de errores ───
function traducirError(err) {
  const mapa = {
    'auth/invalid-email':          'El correo no es válido.',
    'auth/user-disabled':          'Esta cuenta ha sido deshabilitada.',
    'auth/user-not-found':         'No existe una cuenta con ese correo.',
    'auth/wrong-password':         'Contraseña incorrecta.',
    'auth/invalid-credential':     'Correo o contraseña incorrectos.',
    'auth/too-many-requests':      'Demasiados intentos. Espera un momento e intenta de nuevo.',
    'auth/network-request-failed': 'Sin conexión a internet. Verifica tu red.',
    'auth/popup-closed-by-user':   'Cerraste la ventana de Google antes de completar el inicio de sesión.',
    'auth/cancelled-popup-request':'Ya hay una ventana de Google abierta. Intenta de nuevo.',
    'auth/popup-blocked':          'El navegador bloqueó la ventana emergente. Habilita popups para este sitio.',
  };

  return mapa[err?.code] ?? err?.message ?? 'Ocurrió un error inesperado.';
}
