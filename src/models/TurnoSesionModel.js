import { TurnoModel } from './LocalModel';
import { TURNOS, normalizarRol, rolTieneTurno } from './authModel';

// ─── Constantes ──────────────────────────────────────────────────────────────
export const MINUTOS_EXTRA = 15;
export const MINUTOS_AVISO = 15;

const MINUTO = 60 * 1000;
const ZONA_HORARIA = 'America/Santiago';
const ROLES_SIN_RESTRICCION = ['administrador', 'supervisor', 'cocinero'];

export const MOTIVOS_SALIDA = {
  manual: 'Cerró sesión',
  fin_turno: 'Fin de turno',
  tiempo_extra: 'Fin del tiempo extra',
  sin_conexion: 'Se perdió la conexión',
  cuenta_desactivada: 'Cuenta desactivada',
};

// ─── Restricción de turno ────────────────────────────────────────────────────
export function tieneRestriccionDeTurno(usuario) {
  if (!usuario?.rol || ROLES_SIN_RESTRICCION.includes(normalizarRol(usuario.rol))) return false;
  return Boolean(usuario.restriccionHorario ?? rolTieneTurno(usuario.rol));
}

// ─── Hora de Chile ───────────────────────────────────────────────────────────
function minutoDelDiaCL(fecha) {
  const partes = new Intl.DateTimeFormat('en-GB', {
    timeZone: ZONA_HORARIA, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(fecha);
  const valor = (tipo) => Number(partes.find((parte) => parte.type === tipo)?.value || 0);
  return valor('hour') * 60 + valor('minute');
}

export function horaCL(ms) {
  return TurnoModel.minutosAHora(minutoDelDiaCL(new Date(ms)));
}

// ─── Estado del turno ────────────────────────────────────────────────────────
// Calcula el turno en curso (o el último que terminó) con fechas completas, para que los turnos
// que cruzan la medianoche y el tiempo extra se comparen igual que los demás.
// Devuelve null si no hay un horario que aplicar.
export function estadoTurno(usuario, horarioLocal, ahora = Date.now()) {
  const turno = usuario?.turno || 'dia';
  const horario = horarioLocal?.getTurno(turno === 'noche' ? 'turnoNoche' : 'turnoDia');
  if (!horario) return null;

  const desdeInicio = (minutoDelDiaCL(new Date(ahora)) - horario.inicioEnMinutos() + 1440) % 1440;
  const inicio = Math.floor(ahora / MINUTO) * MINUTO - desdeInicio * MINUTO;
  const finNormal = inicio + Math.round(horario.duracionHoras() * 60) * MINUTO;

  // Una solicitud solo vale para el turno en el que se pidió.
  const solicitud = usuario?.tiempoExtra?.finTurno === new Date(finNormal).toISOString()
    ? usuario.tiempoExtra
    : null;
  const extra = solicitud?.estado === 'aceptada' ? solicitud.minutos : 0;
  const fin = finNormal + extra * MINUTO;

  return {
    etiqueta: TURNOS[turno]?.label ?? turno,
    horaInicio: horario.hora_inicio,
    horaFin: horario.hora_fin,
    finNormal,
    fin,
    extra,
    solicitud,
    dentro: ahora < fin,
    minutosRestantes: Math.max(0, Math.ceil((fin - ahora) / MINUTO)),
  };
}

export function mensajeFueraDeTurno(estado) {
  return `No puedes iniciar sesión porque no es la hora de tu turno. Tu turno ${estado.etiqueta.toLowerCase()} es de ${estado.horaInicio} a ${estado.horaFin}.`;
}

export function mensajeFinDeTurno(estado) {
  return estado.extra
    ? `Terminó tu tiempo extra (hasta las ${horaCL(estado.fin)}). Tu sesión se cerró.`
    : `Terminó tu turno (${estado.horaInicio} a ${estado.horaFin}). Tu sesión se cerró.`;
}

// ─── Solicitudes de tiempo extra ─────────────────────────────────────────────
// Se pueden responder hasta que se acabaría el tiempo pedido; después ya no sirven.
export function solicitudVigente(tiempoExtra, ahora = Date.now()) {
  if (tiempoExtra?.estado !== 'pendiente') return false;
  return ahora < new Date(tiempoExtra.finTurno).getTime() + tiempoExtra.minutos * MINUTO;
}

// ─── Texto de la salida en el historial ──────────────────────────────────────
export function describirSalida(registro) {
  if (!registro?.salida) return '';
  const motivo = MOTIVOS_SALIDA[registro.motivoSalida]
    ?? (registro.cierreAutomatico ? 'Cierre automático' : '');
  const extra = registro.minutosExtra
    ? `+${registro.minutosExtra} min extra${registro.extraAprobadoPor ? ` (aprobó ${registro.extraAprobadoPor})` : ''}`
    : '';
  return [motivo, extra].filter(Boolean).join(' · ');
}
