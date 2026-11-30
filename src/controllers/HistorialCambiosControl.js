import { addDoc, collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase';
import {
  SUBCOLECCION_HISTORIAL_CAMBIOS,
  TIPOS_CAMBIO,
  calcularCambios,
  cambiosIniciales,
  construirRegistroCambio,
} from '../models/HistorialCambiosModel';

const historialRef = (uid) => collection(db, 'usuarios', uid, SUBCOLECCION_HISTORIAL_CAMBIOS);

/**
 * Compara la cuenta antes y después del cambio y, si hubo diferencias, guarda un registro en
 * usuarios/{uid}/historialCambios. Devuelve el registro guardado, o null si no cambió nada.
 * `realizadoPor` es el usuario de la sesión (el de useAuth).
 */
export async function registrarCambiosDeCuenta({ uid, antes, despues, realizadoPor, tipo = TIPOS_CAMBIO.EDICION }) {
  if (!uid) return null;
  const cambios = calcularCambios(antes, despues);
  if (cambios.length === 0) return null;
  const registro = construirRegistroCambio({ tipo, cambios, realizadoPor });
  await addDoc(historialRef(uid), registro);
  return registro;
}

/** Registra el alta de una cuenta (creación desde Personal o aprobación de una solicitud). */
export async function registrarAltaDeCuenta({ uid, cuenta, realizadoPor, tipo = TIPOS_CAMBIO.CREACION }) {
  if (!uid) return null;
  const registro = construirRegistroCambio({ tipo, cambios: cambiosIniciales(cuenta), realizadoPor });
  await addDoc(historialRef(uid), registro);
  return registro;
}

/** Escucha en tiempo real el historial de cambios (más recientes primero). Devuelve la función para cancelar. */
export function suscribirHistorialCambios(uid, onDatos, onError) {
  const consulta = query(historialRef(uid), orderBy('fecha', 'desc'), limit(100));
  return onSnapshot(
    consulta,
    (resultado) => onDatos(resultado.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (error) => {
      console.error('No se pudo leer historialCambios:', error);
      if (onError) onError(error);
    },
  );
}