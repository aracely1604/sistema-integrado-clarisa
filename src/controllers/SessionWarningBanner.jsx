import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiAlertCircle, FiClock } from 'react-icons/fi';
import { useAuth, minutosHastaFinTurno } from './AuthContext';
import { logoutEmpleado } from './AuthControl';
import { cerrarSesion } from '../models/authModel';

import '../css/SessionWarningBanner.css';

// ─── Constantes ───
const UMBRAL = 15;

// ─── Componente ───
export default function SessionWarningBanner() {
  const { usuario } = useAuth();
  const navigate = useNavigate();
  const [mins, setMins] = useState(null);

  // ─── Minutos restantes de turno ───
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

  // ─── Visibilidad del banner ───
  const visible = mins !== null && mins <= UMBRAL && mins > 0;

  if (!visible) return null;

  // ─── Estado visual y mensaje ───
  const esUrgente = mins !== null && mins <= 5;
  const Icono     = esUrgente ? FiAlertCircle : FiClock;

  const mensaje = mins <= 1
    ? 'Tu sesión se cerrará en menos de 1 minuto.'
    : `Tu sesión se cerrará automáticamente en ${mins} min.`;

  // ─── Render ───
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
        onClick={() => logoutEmpleado(usuario?.perfilId).catch(() => {}).finally(() => cerrarSesion(navigate))}
      >
        Cerrar sesión
      </button>
    </div>
  );
}
