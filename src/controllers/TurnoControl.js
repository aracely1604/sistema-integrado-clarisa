import { doc, runTransaction } from 'firebase/firestore';
import { db } from '../firebase';
import { localHorarioDeUsuario } from '../models/authModel';
import { MINUTOS_EXTRA, estadoTurno, solicitudVigente, tieneRestriccionDeTurno } from '../models/TurnoSesionModel';
import { obtenerHorarioLocal, LOCAL_POR_DEFECTO } from './LocalControl';

const usuarioRef = (id) => doc(db, 'usuarios', id);

// ─── Lectura ───
// Horario que limita a esta persona, o null si su rol no tiene límite de turno.
export async function obtenerHorarioDeUsuario(usuario) {
  if (!tieneRestriccionDeTurno(usuario)) return null;
  return obtenerHorarioLocal(localHorarioDeUsuario(usuario) ?? LOCAL_POR_DEFECTO);
}

// ─── Solicitar ───
// La transacción falla sin conexión en vez de quedar en espera, así la persona sabe que no se envió.
export async function solicitarTiempoExtra(perfilId, horarioLocal) {
  await runTransaction(db, async (tx) => {
    const ref = usuarioRef(perfilId);
    const estado = estadoTurno((await tx.get(ref)).data(), horarioLocal);
    if (!estado?.dentro) throw new Error('TURNO_TERMINADO');
    if (['pendiente', 'aceptada'].includes(estado.solicitud?.estado)) return;
    tx.update(ref, {
      tiempoExtra: {
        estado: 'pendiente',
        minutos: MINUTOS_EXTRA,
        finTurno: new Date(estado.finNormal).toISOString(),
        solicitadoEn: new Date().toISOString(),
      },
    });
  });
}

// ─── Responder ───
export async function responderTiempoExtra(perfilId, aceptar, responsable) {
  await runTransaction(db, async (tx) => {
    const ref = usuarioRef(perfilId);
    const tiempoExtra = (await tx.get(ref)).data()?.tiempoExtra;
    if (!solicitudVigente(tiempoExtra)) throw new Error('SOLICITUD_NO_VIGENTE');
    tx.update(ref, {
      'tiempoExtra.estado': aceptar ? 'aceptada' : 'rechazada',
      'tiempoExtra.respondidoEn': new Date().toISOString(),
      'tiempoExtra.respondidoPor': responsable,
    });
  });
}
