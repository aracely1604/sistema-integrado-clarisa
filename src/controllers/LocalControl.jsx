import { getDoc, setDoc, onSnapshot } from 'firebase/firestore';
import {
  LocalModel,
  LOCAL_POR_DEFECTO,
  TIPOS_TURNO,
  validarTipoTurno,
  localDocRef,
  localesColRef,
} from '../models/LocalModel';

export { LOCAL_POR_DEFECTO, TIPOS_TURNO };

// ─── Lectura de horario ───
export async function obtenerHorarioLocal(nombreLocal) {
  const snap = await getDoc(localDocRef(nombreLocal));
  return LocalModel.fromFirebase(nombreLocal, snap.exists() ? snap.data() : {});
}

// ─── Actualizar turno ───
export async function actualizarTurnoLocal(nombreLocal, tipoTurno, horario) {
  if (!validarTipoTurno(tipoTurno)) {
    throw new Error(`Tipo de turno inválido: ${tipoTurno}`);
  }

  await setDoc(localDocRef(nombreLocal), {
    [tipoTurno]: {
      hora_inicio: horario.hora_inicio,
      hora_fin: horario.hora_fin,
    },
  }, { merge: true });
}

// ─── Suscripción en vivo ───
export function suscribirLocales(callback) {
  return onSnapshot(localesColRef(), (snap) => {
    if (snap.empty) {
      callback([]);
      return;
    }
    const locales = snap.docs.map(docSnap => LocalModel.fromFirebase(docSnap.id, docSnap.data()));
    callback(locales);
  });
}
