import React, { useEffect, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { useNavigate } from 'react-router-dom';
import { describirSalida } from '../models/TurnoSesionModel';
import { actualizarMiPerfil, suscribirHistorialEmpleado } from '../controllers/EmpleadoControl';
import { suscribirHistorialCambios } from '../controllers/HistorialCambiosControl';
import { ETIQUETAS_TIPO_CAMBIO } from '../models/HistorialCambiosModel';
import { useAuth } from '../controllers/AuthContext';
import { ROLES, TURNOS, LOCAL_LABELS, localesDeUsuario, normalizarRol } from '../models/authModel';
import { db } from '../firebase';
import '../styles/views/profile.css';

function Perfil({ notify, compact = false }) {
  const { usuario: sesion } = useAuth();
  const navigate = useNavigate();
  const [abierto, setAbierto] = useState(false);
  const [telefono, setTelefono] = useState(sesion?.telefono || '');
  const [guardando, setGuardando] = useState(false);
  const [historial, setHistorial] = useState([]);
  const [paginaHistorial, setPaginaHistorial] = useState(0);
  const movimientosPorPagina = 3;
  const paginasHistorial = Math.max(1, Math.ceil(historial.length / movimientosPorPagina));
  const historialVisible = historial.slice(paginaHistorial * movimientosPorPagina, (paginaHistorial + 1) * movimientosPorPagina);

  // Historial de sesión: solo las entradas/salidas del usuario actual (historialPersonal filtrado por su uid).
  const [sesiones, setSesiones] = useState([]);
  const [paginaSesiones, setPaginaSesiones] = useState(0);
  const paginasSesiones = Math.max(1, Math.ceil(sesiones.length / movimientosPorPagina));
  const paginaSesionActual = Math.min(paginaSesiones, paginasSesiones - 1);
  const sesionesVisibles = sesiones.slice(paginaSesionActual * movimientosPorPagina, (paginaSesionActual + 1) * movimientosPorPagina);

  // Cambios de rol y acceso hechos sobre esta cuenta (usuarios/{id}/historialCambios).
  const [cambios, setCambios] = useState([]);
  const [errorCambios, setErrorCambios] = useState(false);
  const [paginaCambios, setPaginaCambios] = useState(0);
  const paginasCambios = Math.max(1, Math.ceil(cambios.length / movimientosPorPagina));
  const paginaCambiosActual = Math.min(paginaCambios, paginasCambios - 1);
  const cambiosVisibles = cambios.slice(paginaCambiosActual * movimientosPorPagina, (paginaCambiosActual + 1) * movimientosPorPagina);

  useEffect(() => {
    if (!sesion) return;
    let vigente = true;
    Promise.all(['ventas', 'autoconsumos'].map((nombreColeccion) => getDocs(collection(db, nombreColeccion))))
      .then((resultados) => {
        const nombreCuenta = [sesion.nombre || sesion.user, sesion.apellido].filter(Boolean).join(' ');
        const registrosUnicos = new Map(resultados.flatMap((resultado) => resultado.docs.map((item) => [item.id, { id: item.id, ...item.data() }])));
        const registros = [...registrosUnicos.values()]
          .filter((item) => [item.usuario, item.trabajadorId, item.uid].some((id) => String(id || '') === String(sesion.uid || sesion.rut)) || item.usuarioNombre === nombreCuenta || item.trabajadorNombre === nombreCuenta)
          .sort((a, b) => new Date(b.fecha || 0) - new Date(a.fecha || 0));
        if (vigente) setHistorial(registros);
      })
      .catch((error) => console.error('No se pudo cargar el historial del perfil:', error));
    return () => { vigente = false; };
  }, [sesion?.uid, sesion?.rut]);

  useEffect(() => {
    const claveHistorial = sesion?.perfilId || sesion?.uid;
    if (!claveHistorial) return undefined;
    const cancelar = suscribirHistorialEmpleado(claveHistorial, (items) => {
      setSesiones([...items].sort((a, b) => (b.entrada ?? '').localeCompare(a.entrada ?? '')));
    });
    return () => cancelar();
  }, [sesion?.perfilId, sesion?.uid]);

  useEffect(() => {
    const claveCambios = sesion?.perfilId || sesion?.uid;
    if (!claveCambios) return undefined;
    setErrorCambios(false);
    const cancelar = suscribirHistorialCambios(
      claveCambios,
      (items) => setCambios(items),
      () => setErrorCambios(true),
    );
    return () => cancelar();
  }, [sesion?.perfilId, sesion?.uid]);

  if (!sesion) return null;
  const nombre = [sesion.nombre || sesion.user, sesion.apellido].filter(Boolean).join(' ');
  const guardarTelefono = async (event) => {
    event.preventDefault();
    setGuardando(true);
    try {
      const datos = await actualizarMiPerfil(sesion, { telefono: telefono.trim() });
      localStorage.setItem('sesion', JSON.stringify({ ...sesion, ...datos }));
      window.dispatchEvent(new Event('sesion-actualizada'));
      setAbierto(false);
      notify('Teléfono actualizado.', 'success');
    } catch (error) {
      console.error('No se pudo actualizar el teléfono:', error);
      notify('No se pudo actualizar el teléfono.', 'error');
    } finally { setGuardando(false); }
  };

  if (compact) return <button className="btn btn-secondary" type="button" onClick={() => navigate('/perfil')}>Perfil</button>;
  return (
    <section data-tour="perfil" className="profile-panel">
      <div className="profile-summary">
        <span className="profile-summary-info"><strong>{nombre}</strong><small>{sesion.email || sesion.user}</small></span>
        <button className="btn btn-secondary" type="button" onClick={() => navigate('/portal')}>Volver al panel</button>
        <button className="btn btn-secondary" type="button" onClick={() => { setTelefono(sesion.telefono || ''); setAbierto(true); }}>Editar teléfono</button>
      </div>
      <div className="profile-details">
        <h2>Perfil</h2>
        <p><strong>RUT:</strong> {sesion.rut || '—'}</p><p><strong>Teléfono:</strong> {sesion.telefono || 'Sin registrar'}</p>
        <p><strong>Rol:</strong> {ROLES[normalizarRol(sesion.rol)]?.label || sesion.rol || '—'}{localesDeUsuario(sesion).length ? ` · ${localesDeUsuario(sesion).map((local) => LOCAL_LABELS[local] || local).join(', ')}` : ''}</p>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <details className="profile-history-details" style={{ flex: '1 1 280px' }}>
          <summary>Mostrar historial ({historial.length})</summary>
          {historial.length ? <>
            {historialVisible.map((registro) => <article className="profile-history-row" key={registro.id}><strong>{registro.tipo === 'autoconsumo' || registro.trabajadorId ? 'Autoconsumo' : 'Venta'} · ${Number(registro.total || 0).toLocaleString('es-CL')}</strong><small>{registro.localNombre || registro.local || 'Local'} · {new Date(registro.fecha || 0).toLocaleString('es-CL')}</small><span>{(registro.productos || []).map((producto) => `${producto.cantidad || 1}× ${producto.nombre}`).join(', ')}</span></article>)}
            {historial.length > movimientosPorPagina && <nav className="profile-history-pagination" aria-label="Páginas del historial">
              <button type="button" onClick={() => setPaginaHistorial((pagina) => Math.max(0, pagina - 1))} disabled={paginaHistorial === 0} aria-label="Página anterior">←</button>
              <span>{paginaHistorial + 1} de {paginasHistorial}</span>
              <button type="button" onClick={() => setPaginaHistorial((pagina) => Math.min(paginasHistorial - 1, pagina + 1))} disabled={paginaHistorial >= paginasHistorial - 1} aria-label="Página siguiente">→</button>
            </nav>}
          </> : <p className="muted">Aún no hay movimientos asociados a tu cuenta.</p>}
        </details>
        <details className="profile-history-details" style={{ flex: '1 1 280px' }}>
          <summary>Historial de sesión ({sesiones.length})</summary>
          {sesiones.length ? <>
            {sesionesVisibles.map((registro) => <article className="profile-history-row" key={registro.id}><strong>Entrada · {registro.entrada}</strong><small>Salida · {registro.salida ?? 'En turno'}{describirSalida(registro) && ` · ${describirSalida(registro)}`}</small><span>Turno: {TURNOS[registro.turno]?.label ?? registro.turno ?? '—'}</span></article>)}
            {sesiones.length > movimientosPorPagina && <nav className="profile-history-pagination" aria-label="Páginas del historial de sesión">
              <button type="button" onClick={() => setPaginaSesiones(Math.max(0, paginaSesionActual - 1))} disabled={paginaSesionActual === 0} aria-label="Página anterior">←</button>
              <span>{paginaSesionActual + 1} de {paginasSesiones}</span>
              <button type="button" onClick={() => setPaginaSesiones(Math.min(paginasSesiones - 1, paginaSesionActual + 1))} disabled={paginaSesionActual >= paginasSesiones - 1} aria-label="Página siguiente">→</button>
            </nav>}
          </> : <p className="muted">Aún no hay sesiones registradas en tu cuenta.</p>}
        </details>
        <details className="profile-history-details" style={{ flex: '1 1 280px' }}>
          <summary>Cambios de rol y acceso ({cambios.length})</summary>
          {errorCambios ? <p className="muted">No se pudieron cargar los cambios de tu cuenta.</p> : cambios.length ? <>
            {cambiosVisibles.map((registro) => <article className="profile-history-row" key={registro.id}>
              <strong>{ETIQUETAS_TIPO_CAMBIO[registro.tipo] ?? 'Cambio'} · {registro.fecha ? new Date(registro.fecha).toLocaleString('es-CL', { timeZone: 'America/Santiago' }) : '—'}</strong>
              <small>Por {registro.realizadoPor?.nombre ?? 'Desconocido'}</small>
              <span>{(registro.cambios || []).map((cambio) => `${cambio.etiqueta}: ${cambio.anterior} → ${cambio.nuevo}`).join(' · ')}</span>
            </article>)}
            {cambios.length > movimientosPorPagina && <nav className="profile-history-pagination" aria-label="Páginas de cambios de rol y acceso">
              <button type="button" onClick={() => setPaginaCambios(Math.max(0, paginaCambiosActual - 1))} disabled={paginaCambiosActual === 0} aria-label="Página anterior">←</button>
              <span>{paginaCambiosActual + 1} de {paginasCambios}</span>
              <button type="button" onClick={() => setPaginaCambios(Math.min(paginasCambios - 1, paginaCambiosActual + 1))} disabled={paginaCambiosActual >= paginasCambios - 1} aria-label="Página siguiente">→</button>
            </nav>}
          </> : <p className="muted">Aún no hay cambios de rol o acceso en tu cuenta.</p>}
        </details>
        </div>
      </div>
      {abierto && <div className="profile-modal-backdrop"><form className="profile-modal" onSubmit={guardarTelefono} role="dialog" aria-modal="true"><div className="modal-head"><h2>Editar perfil</h2><button className="icon-btn" type="button" onClick={() => setAbierto(false)}>×</button></div><label>Teléfono<input className="field" type="tel" value={telefono} onChange={(event) => setTelefono(event.target.value)} /></label><div className="modal-actions"><button className="btn btn-secondary" type="button" onClick={() => setAbierto(false)}>Cancelar</button><button className="btn btn-primary" type="submit" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button></div></form></div>}
    </section>
  );
}
export default Perfil;