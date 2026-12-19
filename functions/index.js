import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { cerrarSesionesCaidas } from './cerrarSesiones.js';

initializeApp();

// Cada 5 minutos cierra las sesiones que dejaron de dar señal (sin internet, crasheo o apagón).
export const cerrarSesionesSinSenal = onSchedule(
  {
    schedule: 'every 5 minutes',
    region: 'us-central1',
    timeZone: 'America/Santiago',
    maxInstances: 1,
  },
  async () => {
    const { cerradas, fallidas } = await cerrarSesionesCaidas(getFirestore());
    if (cerradas.length) logger.info(`Sesiones cerradas por falta de señal: ${cerradas.length}`, { cerradas });
    fallidas.forEach(({ id, error }) => logger.error(`No se pudo cerrar la sesión de ${id}`, error));
  },
);
