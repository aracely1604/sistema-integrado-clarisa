// ─── Constantes ───
// Minutos sin señal antes de cerrar la sesión. La revisión corre cada 5 minutos,
// así que el cierre real ocurre entre este margen y 5 minutos más.
export const MINUTOS_SIN_SENAL = 5;

const ZONA_HORARIA = 'America/Santiago';
const FAILED_PRECONDITION = 9;
const NOT_FOUND = 5;

// ─── Fecha y hora ───
// Mismo formato que usa la app en historialPersonal: "AAAA-MM-DD HH:mm".
export function fechaHoraCL(fecha) {
  const dia = fecha.toLocaleDateString('en-CA', { timeZone: ZONA_HORARIA });
  const hora = fecha.toLocaleTimeString('en-GB', {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: ZONA_HORARIA,
  });
  return `${dia} ${hora}`;
}

// ─── Cierre de una sesión ───
async function cerrarSesion(db, usuario, ahora) {
  const pendientes = await db.collection('historialPersonal')
    .where('empleadoId', '==', usuario.id)
    .where('salida', '==', null)
    .get();

  const ultimaSenal = fechaHoraCL(usuario.updateTime.toDate());
  const lote = db.batch();

  // La condición evita cerrar a alguien que recuperó la conexión justo ahora:
  // si el documento cambió desde que se leyó, no se escribe nada.
  lote.update(
    usuario.ref,
    { sesionActiva: false, sesionCerradaEn: ahora.toISOString() },
    { lastUpdateTime: usuario.updateTime },
  );
  pendientes.docs.forEach((registro) => {
    const entrada = registro.data().entrada ?? '';
    lote.update(registro.ref, {
      salida: ultimaSenal >= entrada ? ultimaSenal : entrada,
      cierreAutomatico: true,
      motivoSalida: 'sin_conexion',
    });
  });

  await lote.commit();
}

// ─── Revisión de todas las sesiones ───
// La última señal se mide con updateTime (hora del servidor) y no con ultimaConexion,
// que usa el reloj de cada equipo y puede estar atrasado o adelantado.
export async function cerrarSesionesCaidas(db, ahora = new Date()) {
  const limite = ahora.getTime() - MINUTOS_SIN_SENAL * 60 * 1000;
  const activos = await db.collection('usuarios').where('sesionActiva', '==', true).get();
  const caidos = activos.docs.filter((usuario) => usuario.updateTime.toMillis() < limite);

  const cerradas = [];
  const fallidas = [];
  await Promise.all(caidos.map(async (usuario) => {
    try {
      await cerrarSesion(db, usuario, ahora);
      cerradas.push(usuario.id);
    } catch (error) {
      // Volvió a dar señal o se eliminó la cuenta: no hay nada que cerrar.
      if (error?.code === FAILED_PRECONDITION || error?.code === NOT_FOUND) return;
      fallidas.push({ id: usuario.id, error });
    }
  }));

  return { cerradas, fallidas };
}
