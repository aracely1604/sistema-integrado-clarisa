import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiAlertCircle, FiClock } from 'react-icons/fi';
import { useAuth, minutosHastaFinTurno } from './AuthContext';
import { logoutEmpleado } from './AuthControl';
import { cerrarSesion } from '../models/authModel';

import '../css/SessionWarningBanner.css';

const UMBRAL = 15; // minutos antes del fin de turno en que aparece el banner

export default function SessionWarningBanner() {
  const { usuario } = useAuth();
  const navigate = useNavigate();
  const [mins, setMins] = useState(null);

  // Calcular minutos restantes cada 30 segundos
  useEffect(() => {
    if (!usuario?.restriccionHorario || !usuario?.turno || usuario?.esAdmin) {
      setMins(null);
      return;
    }

    function actualizar() {
      setMins(minutosHastaFinTurno(usuario.turno, usuario.horarioLocal));
    }

    actualizar();
    const intervalo = setInterval(actualizar, 30 * 1000);
    return () => clearInterval(intervalo);
  }, [usuario?.uid, usuario?.restriccionHorario, usuario?.turno, usuario?.esAdmin, usuario?.horarioLocal]);

  const visible = mins !== null && mins <= UMBRAL && mins > 0;

  // No renderizar nada hasta que falten 15 min o menos
  if (!visible) return null;

  const esUrgente = mins !== null && mins <= 5;
  const Icono     = esUrgente ? FiAlertCircle : FiClock;

  const mensaje = mins <= 1
    ? 'Tu sesión se cerrará en menos de 1 minuto.'
    : `Tu sesión se cerrará automáticamente en ${mins} min.`;

  return (
    <div className={`swb-banner ${esUrgente ? 'swb-urgente' : 'swb-normal'}`}>
      <Icono size={16} className="swb-icon" />

      <div className="swb-textwrap">
        <p className="swb-titulo">{esUrgente ? '¡Turno terminando!' : 'Turno próximo a finalizar'}</p>
        <p className="swb-mensaje">{mensaje}</p>
      </div>

      <button
        type="button"
        className="swb-btn"
        // logoutEmpleado registra la salida en historialPersonal y marca sesionActiva: false;
        // luego cerrarSesion limpia la sesión local y vuelve al login.
        onClick={() => logoutEmpleado(usuario?.perfilId).catch(() => {}).finally(() => cerrarSesion(navigate))}
      >
        Cerrar sesión
      </button>
    </div>
  );
}