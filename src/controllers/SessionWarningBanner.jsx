import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { FiAlertCircle, FiClock, FiMinus } from 'react-icons/fi';
import { useAuth } from './AuthContext';
import { solicitarTiempoExtra } from './TurnoControl';
import { cerrarSesion } from '../models/authModel';
import { MINUTOS_AVISO, MINUTOS_EXTRA, estadoTurno, horaCL, tieneRestriccionDeTurno } from '../models/TurnoSesionModel';

import '../css/SessionWarningBanner.css';

const MINUTOS_URGENTE = 5;

// ─── Componente ───
// Va fijo arriba y por encima de las ventanas emergentes, para que se vea en todas las pantallas.
// Se puede minimizar; vuelve a abrirse cuando quedan 5 minutos o cuando responden la solicitud.
export default function SessionWarningBanner() {
  const { usuario } = useAuth();
  const navigate = useNavigate();
  const [ahora, setAhora] = useState(() => Date.now());
  const [minimizado, setMinimizado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');

  // ─── Estado del turno ───
  const conTurno = tieneRestriccionDeTurno(usuario);
  const estado = conTurno ? estadoTurno(usuario, usuario.horarioLocal, ahora) : null;
  const respuesta = estado?.solicitud?.estado;
  const urgente = Boolean(estado) && estado.minutosRestantes <= MINUTOS_URGENTE;

  useEffect(() => {
    if (!conTurno) return undefined;
    setAhora(Date.now());
    const intervalo = setInterval(() => setAhora(Date.now()), 10 * 1000);
    return () => clearInterval(intervalo);
  }, [conTurno, usuario?.uid]);

  useEffect(() => {
    setMinimizado(false);
    setError('');
  }, [urgente, respuesta]);

  // ─── Visibilidad del banner ───
  if (!estado?.dentro) return null;
  if (estado.minutosRestantes > MINUTOS_AVISO && respuesta !== 'aceptada') return null;

  const mins = estado.minutosRestantes;
  const tiempo = mins <= 1 ? 'menos de 1 min' : `${mins} min`;
  const variante = urgente ? 'swb-urgente' : 'swb-normal';
  const Icono = urgente ? FiAlertCircle : FiClock;

  if (minimizado) {
    return createPortal(
      <button type="button" className={`swb-chip ${variante}`} onClick={() => setMinimizado(false)} aria-label={`Quedan ${tiempo} de turno. Ver opciones`}>
        <Icono size={14} /> {tiempo}
      </button>,
      document.body,
    );
  }

  // ─── Solicitud de tiempo extra ───
  const pedirTiempo = async () => {
    setEnviando(true);
    setError('');
    try {
      await solicitarTiempoExtra(usuario.perfilId, usuario.horarioLocal);
    } catch (err) {
      console.error('No se pudo solicitar tiempo extra:', err);
      setError('No se pudo enviar la solicitud. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      setEnviando(false);
    }
  };

  const tituloTurno = urgente ? '¡Turno terminando!' : 'Turno próximo a finalizar';
  const titulo = respuesta === 'aceptada'
    ? `Tiempo extra aprobado: hasta las ${horaCL(estado.fin)}`
    : tituloTurno;
  const detalle = {
    pendiente: 'Solicitud enviada. Espera la respuesta de un supervisor o administrador.',
    rechazada: 'Tu solicitud de tiempo extra fue rechazada.',
  }[respuesta];
  const puedePedir = !['pendiente', 'aceptada'].includes(respuesta);

  // ─── Render ───
  return createPortal(
    <div className={`swb-banner ${variante}`} role="status">
      <div className="swb-cabecera">
        <Icono size={18} className="swb-icon" />
        <div className="swb-textwrap">
          <p className="swb-titulo">{titulo}</p>
          <p className="swb-mensaje">Tu sesión se cerrará en {tiempo}.</p>
          {detalle && <p className="swb-mensaje">{detalle}</p>}
          {error && <p className="swb-mensaje swb-error" role="alert">{error}</p>}
        </div>
        <button type="button" className="swb-minimizar" onClick={() => setMinimizado(true)} aria-label="Minimizar aviso">
          <FiMinus size={16} />
        </button>
      </div>
      <div className="swb-acciones">
        {puedePedir && (
          <button type="button" className="swb-btn swb-btn-principal" onClick={pedirTiempo} disabled={enviando}>
            {enviando ? 'Enviando…' : `Solicitar ${MINUTOS_EXTRA} min más`}
          </button>
        )}
        <button type="button" className="swb-btn" onClick={() => cerrarSesion(navigate)}>Cerrar sesión</button>
      </div>
    </div>,
    document.body,
  );
}
