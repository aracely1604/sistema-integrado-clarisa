import { useState } from 'react';
import { FiClock } from 'react-icons/fi';
import { useAuth } from '../controllers/AuthContext';
import { responderTiempoExtra } from '../controllers/TurnoControl';
import { LOCAL_LABELS, etiquetaRol, localesDeUsuario } from '../models/authModel';
import { horaCL, solicitudVigente } from '../models/TurnoSesionModel';
import '../css/SolicitudesTiempoExtra.css';

// Solicitudes de tiempo extra por responder. Se muestra arriba de la lista en "Ver usuarios".
export default function SolicitudesTiempoExtra({ usuarios }) {
  const { usuario } = useAuth();
  const [enviando, setEnviando] = useState(null);
  const [error, setError] = useState('');

  const pendientes = usuarios.filter((u) => solicitudVigente(u.tiempoExtra));
  if (pendientes.length === 0 && !error) return null;

  const responder = async (persona, aceptar) => {
    setEnviando(persona.id);
    setError('');
    try {
      await responderTiempoExtra(persona.id, aceptar, usuario?.user || usuario?.email || 'Administrador');
    } catch (err) {
      console.error('No se pudo responder la solicitud de tiempo extra:', err);
      setError(err?.message === 'SOLICITUD_NO_VIGENTE'
        ? 'La solicitud ya fue respondida o venció.'
        : 'No se pudo guardar la respuesta. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      setEnviando(null);
    }
  };

  return (
    <section className="ste-panel" aria-label="Solicitudes de tiempo extra">
      <p className="ste-titulo"><FiClock size={15} /> Solicitudes de tiempo extra · {pendientes.length}</p>
      {error && <p className="ste-error" role="alert">{error}</p>}
      {pendientes.map((persona) => {
        const fin = new Date(persona.tiempoExtra.finTurno).getTime();
        const { minutos } = persona.tiempoExtra;
        const local = LOCAL_LABELS[localesDeUsuario(persona)[0]];
        return (
          <div key={persona.id} className="ste-fila">
            <div className="ste-datos">
              <strong>{[persona.nombre, persona.apellido].filter(Boolean).join(' ') || persona.email}</strong>
              <span>{[etiquetaRol(persona.rol), local].filter(Boolean).join(' · ')}</span>
              <span>Pide {minutos} min más: de {horaCL(fin)} a {horaCL(fin + minutos * 60 * 1000)}</span>
            </div>
            <div className="ste-acciones">
              <button type="button" className="ste-btn" disabled={enviando === persona.id} onClick={() => responder(persona, false)}>Rechazar</button>
              <button type="button" className="ste-btn ste-btn-aceptar" disabled={enviando === persona.id} onClick={() => responder(persona, true)}>Aceptar</button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
