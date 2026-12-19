import React, { useEffect, useState } from 'react';
import { collection, doc, onSnapshot, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../controllers/AuthContext';
import {
  cerrarSesion, obtenerVistaInicial, normalizarRol,
  ROL_ADMIN, ROL_SUPERVISOR, esAdministrador, puedeGestionarCuentas, puedeAsignarRol, etiquetaRol,
  ROLES, TURNOS, LOCALES_LIST, LOCAL_LABELS, LOCAL_COLORS,
  localesAsignados, localesDeUsuario, construirLocalAsignado, rolUsaUnSoloLocal, rolTieneTurno,
} from '../models/authModel';
import { registrarAltaDeCuenta } from '../controllers/HistorialCambiosControl';
import { solicitudVigente } from '../models/TurnoSesionModel';
import { TIPOS_CAMBIO } from '../models/HistorialCambiosModel';
import PersonalModal, { RolIcon, LocalIcon, TurnoIcon } from '../screens/PersonalScreen';
import LocalesModal from '../screens/LocalesScreen';
import '../styles/views/portal.css';
import { Joyride, ACTIONS, EVENTS, STATUS } from 'react-joyride';
import TourGuiado from '../components/TourGuiado';

// Tour de la ventana "Aprobar solicitudes" (HU-50). Los pasos cuyo elemento no exista se omiten
// (por ejemplo, si no hay solicitudes pendientes solo se explican la lista y los botones).
const PASOS_TOUR_SOLICITUDES = [
  { target: '[data-tour="sol-lista"]', content: 'Aquí aparecen las cuentas nuevas que esperan aprobación. Si no hay ninguna, verás el aviso "No hay solicitudes pendientes".' },
  { target: '[data-tour="sol-datos"]', content: 'Revisa los datos de quien se registró: nombre, RUT, correo y teléfono.' },
  { target: '[data-tour="sol-rol"]', content: 'Elige el rol, el local asignado y el turno que tendrá esta persona. Cajero, Cocinero y Delivery tienen un solo local y turno; Administrador y Supervisor no tienen turno. Solo el Administrador puede asignar el rol Supervisor.' },
  { target: '[data-tour="sol-acciones"]', content: '"Aceptar" activa la cuenta con el rol elegido y "No aceptar" rechaza la solicitud.' },
  { target: '[data-tour="sol-botones"]', content: 'Las solicitudes se actualizan solas en tiempo real. "Cerrar" te devuelve al panel principal.' },
];
// La jerarquía de roles (quién puede asignar qué) vive en authModel.js y es la misma para toda la app.
const ROLES_CON_ACCESO_PORTAL = [ROL_ADMIN, ROL_SUPERVISOR, 'cajero'];

// Asignación por defecto que se muestra en cada solicitud pendiente (igual que al crear un empleado en Personal).
const ASIGNACION_INICIAL = {
  rol: 'cajero',
  localAsignado: construirLocalAsignado(['comidaRapida']),
  turno: 'dia',
};

function Portal({ navigate, notify }) {
  const [mostrarSolicitudes, setMostrarSolicitudes] = useState(false);
  const [mostrarUsuarios, setMostrarUsuarios] = useState(false);
  const [mostrarTurnos, setMostrarTurnos] = useState(false);
  const [solicitudes, setSolicitudes] = useState([]);
  const [asignaciones, setAsignaciones] = useState({});
  const { usuario } = useAuth();
  const [sesionGuardada] = useState(() => JSON.parse(localStorage.getItem('sesion') || 'null'));
  // Tutorial guiado (HU-49): se abre solo la primera vez y se puede reactivar con el botón "Ver tutorial".
  const [tutorialManual, setTutorialManual] = useState(false);
  const [tutorialCerrado, setTutorialCerrado] = useState(false);
  const [tutorialClave, setTutorialClave] = useState(0); // cambia en cada reactivación para reiniciar desde el paso 1
  // Firebase es la fuente principal; localStorage permite completar la
  // transición inmediatamente después de iniciar sesión.
  const sesion = usuario || sesionGuardada;

  // Administrador y supervisor entran al Portal con las mismas opciones; el supervisor no ve "Horarios de locales".
  const rolSesion = normalizarRol(sesion?.rol);
  const esAdminPortal = esAdministrador(rolSesion);
  const gestionaCuentas = puedeGestionarCuentas(rolSesion);

  // Activación automática: se abre solo si ya cargó el usuario real de Firestore y aún no tiene
  // registrado el tutorial como visto. "Ver tutorial" lo abre de forma manual en cualquier momento.
  const abrirTutorialSolo = Boolean(usuario?.uid) && !usuario?.onboarding?.completado && !tutorialCerrado;
  const tutorialActivo = tutorialManual || abrirTutorialSolo;

  const guardarEstadoTutorial = async (estado) => {
    if (!usuario?.uid) return;
    try {
      await updateDoc(doc(db, 'usuarios', usuario.uid), {
        onboarding: { completado: true, estado, fecha: new Date().toISOString() },
      });
    } catch (error) {
      console.error('No se pudo guardar el estado del tutorial:', error);
    }
  };

  const manejarEventoTutorial = (datos) => {
    // Cerrar con la X cuenta como omitir el tutorial (si no, la X solo avanza de paso).
    const cerroConX = datos.type === EVENTS.STEP_AFTER && datos.action === ACTIONS.CLOSE;
    if (datos.type !== EVENTS.TOUR_END && !cerroConX) return;
    setTutorialManual(false);
    setTutorialCerrado(true);
    guardarEstadoTutorial(cerroConX || datos.status === STATUS.SKIPPED ? 'omitido' : 'completado');
  };

  const reactivarTutorial = () => {
    setTutorialClave((clave) => clave + 1);
    setTutorialManual(true);
  };

  useEffect(() => {
    if (!sesion) {
      navigate('login');
      return;
    }

    if (!ROLES_CON_ACCESO_PORTAL.includes(rolSesion)) navigate(obtenerVistaInicial(sesion));
  }, [sesion, rolSesion, navigate]);

  useEffect(() => {
    if (!sesion || !gestionaCuentas) return undefined;

    const consulta = query(collection(db, 'solicitudesUsuarios'), where('estado', '==', 'pendiente'));
    const cancelarEscucha = onSnapshot(
      consulta,
      (resultado) => {
        const pendientes = resultado.docs.map((documento) => ({ id: documento.id, ...documento.data() }));
        setSolicitudes(pendientes);
      },
      (error) => {
        console.error('No se pudieron escuchar solicitudes:', error);
        notify('No se pudieron escuchar las solicitudes de Firebase.', 'error');
      },
    );

    return () => cancelarEscucha();
  }, [sesion, gestionaCuentas, notify]);

  // Solicitudes de tiempo extra: se avisan en la tarjeta "Ver usuarios", donde se responden.
  const [pidenTiempo, setPidenTiempo] = useState([]);
  const [, revisarVigencia] = useState(0);
  useEffect(() => {
    if (!usuario?.uid || !gestionaCuentas) return undefined;
    const cancelar = onSnapshot(
      query(collection(db, 'usuarios'), where('tiempoExtra.estado', '==', 'pendiente')),
      (resultado) => setPidenTiempo(resultado.docs.map((documento) => documento.data().tiempoExtra)),
      (error) => console.error('No se pudieron escuchar las solicitudes de tiempo extra:', error),
    );
    const intervalo = setInterval(() => revisarVigencia((n) => n + 1), 30 * 1000);
    return () => { cancelar(); clearInterval(intervalo); };
  }, [usuario?.uid, gestionaCuentas]);
  const tiempoExtraPendiente = pidenTiempo.filter((solicitud) => solicitudVigente(solicitud)).length;

  const marcarNotificacionLeida = async (uid) => {
    try {
      await updateDoc(doc(db, 'notificacionesAdmin', `usuario-${uid}`), { leida: true });
    } catch (error) {
      console.error('No se pudo marcar la notificación como leída:', error);
    }
  };

  // ── Asignación de rol / local / turno por solicitud ────────────────────────
  const asignacionDe = (id) => asignaciones[id] ?? ASIGNACION_INICIAL;

  const actualizarAsignacion = (id, cambios) => {
    setAsignaciones((actuales) => ({ ...actuales, [id]: { ...(actuales[id] ?? ASIGNACION_INICIAL), ...cambios } }));
  };

  const cambiarRol = (id, rol) => {
    const actual = asignacionDe(id);
    let locales = localesAsignados(actual.localAsignado);
    if (rol === ROL_ADMIN) locales = [];
    // Los roles de un solo local conservan como máximo uno.
    if (rolUsaUnSoloLocal(rol) && locales.length > 1) locales = locales.slice(0, 1);
    actualizarAsignacion(id, {
      rol,
      localAsignado: construirLocalAsignado(locales),
      turno: rolTieneTurno(rol) ? (actual.turno ?? 'dia') : null,
    });
  };

  const alternarLocal = (id, local) => {
    const actual = asignacionDe(id);
    const locales = localesAsignados(actual.localAsignado);
    const nuevos = rolUsaUnSoloLocal(actual.rol)
      ? [local]
      : (locales.includes(local) ? locales.filter((l) => l !== local) : [...locales, local]);
    actualizarAsignacion(id, { localAsignado: construirLocalAsignado(nuevos) });
  };

  const aceptarSolicitud = async (solicitud) => {
    const asignacion = asignacionDe(solicitud.id);
    const infoRol = ROLES[asignacion.rol];
    const locales = localesAsignados(asignacion.localAsignado);

    if (!infoRol) {
      notify('Selecciona un rol para esta cuenta.', 'error');
      return;
    }
    if (!puedeAsignarRol(rolSesion, asignacion.rol)) {
      notify(
        rolSesion === ROL_SUPERVISOR && asignacion.rol === ROL_SUPERVISOR
          ? 'Un supervisor no puede asignar el rol de supervisor.'
          : 'No tienes permisos para asignar este rol.',
        'error',
      );
      return;
    }
    if (rolUsaUnSoloLocal(asignacion.rol) && locales.length === 0) {
      notify(`Selecciona el local asignado para el rol ${etiquetaRol(asignacion.rol)}.`, 'error');
      return;
    }

    const localAsignado = construirLocalAsignado(locales);
    const turno = rolTieneTurno(asignacion.rol) ? (asignacion.turno ?? 'dia') : null;
    const aprobadoEn = new Date().toISOString();
    const usuarioAprobado = {
      uid: solicitud.uid,
      user: [solicitud.nombre, solicitud.apellido].filter(Boolean).join(' ') || solicitud.user || solicitud.email || '',
      email: String(solicitud.email || solicitud.correo || (String(solicitud.user || '').includes('@') ? solicitud.user : '')).trim().toLowerCase(),
      nombre: solicitud.nombre,
      apellido: solicitud.apellido,
      rut: solicitud.rut,
      telefono: solicitud.telefono || '',
      rol: asignacion.rol,
      localAsignado,
      turno,
      restriccionHorario: rolTieneTurno(asignacion.rol),
      activo: true,
      creadoEn: solicitud.creadaEn || aprobadoEn,
      aprobadoEn,
      aprobadoPor: sesion.user || sesion.email || 'administrador',
    };

    try {
      await setDoc(doc(db, 'usuarios', solicitud.uid), usuarioAprobado);
      // `estado` de la solicitud (pendiente | aceptada | rechazada) es el flujo de la solicitud, no de la cuenta.
      await updateDoc(doc(db, 'solicitudesUsuarios', solicitud.id), {
        estado: 'aceptada',
        rolAsignado: etiquetaRol(asignacion.rol),
        rolAsignadoValue: asignacion.rol,
        localAsignado,
        turno,
        aprobadaEn: aprobadoEn,
        aprobadaPor: sesion.user || sesion.email || 'administrador',
      });
      await marcarNotificacionLeida(solicitud.uid);
      try {
        await registrarAltaDeCuenta({
          uid: solicitud.uid, cuenta: usuarioAprobado, realizadoPor: usuario ?? sesion, tipo: TIPOS_CAMBIO.APROBACION,
        });
      } catch (errHistorial) {
        console.error('No se pudo registrar el historial de la cuenta:', errHistorial);
      }

      const usuariosLocales = JSON.parse(localStorage.getItem('usuarios')) || [];
      const usuariosSinDuplicado = usuariosLocales.filter((usuario) => usuario.uid !== solicitud.uid && usuario.user !== solicitud.user);
      localStorage.setItem('usuarios', JSON.stringify([...usuariosSinDuplicado, usuarioAprobado]));

      notify('Solicitud aceptada. El otro equipo verá el cambio al instante.', 'success');
    } catch (error) {
      console.error('No se pudo aprobar solicitud:', error);
      notify('No se pudo aprobar la solicitud en Firebase.', 'error');
    }
  };

  const denegarSolicitud = async (solicitud) => {
    try {
      await updateDoc(doc(db, 'solicitudesUsuarios', solicitud.id), {
        estado: 'rechazada',
        rechazadaEn: new Date().toISOString(),
        rechazadaPor: sesion.user || sesion.email || 'administrador',
      });
      await marcarNotificacionLeida(solicitud.uid);
      notify('Solicitud rechazada. El otro equipo verá el cambio al instante.', 'success');
    } catch (error) {
      console.error('No se pudo rechazar solicitud:', error);
      notify('No se pudo rechazar la solicitud en Firebase.', 'error');
    }
  };

  if (!sesion || !ROLES_CON_ACCESO_PORTAL.includes(rolSesion)) return null;
  const esCajero = rolSesion === 'cajero';
  const localSesion = localesDeUsuario(sesion)[0] || 'almacen';
  const rutaCaja = localSesion; // las rutas de caja usan los mismos nombres: almacen | cafeteria | comidaRapida
  const etiquetaLocal = LOCAL_LABELS[localSesion] || 'Almacén';

  return (
    <main className="portal-page">
      <Joyride
        key={tutorialClave}
        run={tutorialActivo}
        continuous
        onEvent={manejarEventoTutorial}
        options={{
          skipBeacon: true,
          showProgress: true,
          buttons: ['back', 'close', 'skip', 'primary'],
        }}
        locale={{
          back: 'Anterior',
          close: 'Cerrar',
          last: 'Finalizar',
          next: 'Siguiente',
          nextWithProgress: 'Siguiente ({current} de {total})',
          skip: 'Saltar',
        }}
        steps={esCajero ? [
          {
            target: '[data-tour="caja"]',
            content: 'Entra a la caja de tu local para abrirla, vender productos y recetas, y registrar tu autoconsumo.',
          },
          {
            target: '[data-tour="inventario"]',
            content: 'Consulta el stock disponible de los productos de tu local.',
          },
          {
            target: '[data-tour="perfil"]',
            content: 'Revisa tus datos e historial, y edita tu teléfono.',
          },
        ] : [
          {
            target: '[data-tour="ventas"]',
            content: 'Aquí revisas el resumen de ventas y el control general de tu local.',
          },
          {
            target: '[data-tour="inventario"]',
            content: 'Desde aquí consultas y controlas el stock disponible de productos.',
          },
          {
            target: '[data-tour="solicitudes"]',
            content: 'Aquí revisas y apruebas o rechazas las cuentas nuevas que esperan acceso al sistema.',
          },
          {
            target: '[data-tour="usuarios"]',
            content: 'Consulta, edita y administra los usuarios registrados en el sistema.',
          },
          ...(esAdminPortal ? [{
            target: '[data-tour="horarios"]',
            content: 'Configura los turnos de cafetería, almacén, comida rápida y delivery.',
          }] : []),
          {
            target: '[data-tour="perfil"]',
            content: 'Consulta tu información e historial y edita tu teléfono.',
          },
        ]}
      />
      <section className="portal-shell">
        <div className="portal-header">
          <div>
            <p className="eyebrow">Panel principal</p>
            <h1>Sistema Integrado</h1>
            <p className="muted">
              Bienvenido/a, <b>{sesion.nombre || sesion.user || sesion.email}</b> ({esCajero ? `cajero · ${etiquetaLocal}` : etiquetaRol(rolSesion).toLowerCase()})
            </p>
          </div>
          <button
            className="btn btn-danger"
            onClick={() => cerrarSesion(navigate)}
          >
            Salir
          </button>
        </div>

        <div className="action-grid">
          {esCajero ? <>
            <button data-tour="caja" onClick={() => navigate(rutaCaja)} className="module-card module-green"><span className="module-icon">Caja</span><strong>Mi caja</strong><small>Ingresar a la caja de {etiquetaLocal} asignada a tu cuenta.</small></button>
            <button data-tour="inventario" onClick={() => navigate('alertas')} className="module-card module-blue"><span className="module-icon">Stock</span><strong>Inventario</strong><small>Consultar el inventario.</small></button>
            <button data-tour="perfil" onClick={() => navigate('perfil')} className="module-card module-users"><span className="module-icon">Perfil</span><strong>Mi perfil</strong><small>Ver tus datos e historial y editar tu teléfono.</small></button>
          </> : <>
          <button data-tour="ventas" onClick={() => navigate('admin')} className="module-card module-green">
            <span className="module-icon">Caja</span>
            <strong>Panel admin</strong>
            <small>Ver resumen de ventas y control general.</small>
          </button>

          <button data-tour="inventario" onClick={() => navigate('alertas')} className="module-card module-blue">
            <span className="module-icon">Stock</span>
            <strong>Inventario</strong>
            <small>Consulta y control de productos.</small>
          </button>

          <button data-tour="solicitudes" onClick={() => setMostrarSolicitudes(true)} className="module-card module-orange">
            <span className="module-icon">User</span>
            <strong>Solicitudes</strong>
            <small>{solicitudes.length} cuenta(s) esperando aprobación.</small>
          </button>

          <button data-tour="usuarios" onClick={() => setMostrarUsuarios(true)} className="module-card module-users">
            <span className="module-icon">Users</span>
            <strong>Ver usuarios</strong>
            <small>Consulta, edita y administra los usuarios registrados.</small>
            {tiempoExtraPendiente > 0 && (
              <small role="status" style={{ marginTop: 8, fontWeight: 700, color: 'var(--color-aviso-texto)' }}>
                {tiempoExtraPendiente === 1 ? '1 solicitud' : `${tiempoExtraPendiente} solicitudes`} de tiempo extra por responder
              </small>
            )}
          </button>

          {esAdminPortal && (
            <button data-tour="horarios" onClick={() => setMostrarTurnos(true)} className="module-card module-green">
              <span className="module-icon">Turno</span>
              <strong>Horarios de locales</strong>
              <small>Configura los turnos de cafetería, almacén, comida rápida y delivery.</small>
            </button>
          )}
          <button data-tour="perfil" onClick={() => navigate('perfil')} className="module-card module-users">
            <span className="module-icon">Perfil</span>
            <strong>Mi perfil</strong>
            <small>Consulta tu información e historial y edita tu teléfono.</small>
          </button>
          </>}
        </div>
      </section>

      <button
        type="button"
        className="tutorial-fab"
        onClick={reactivarTutorial}
        aria-label="Ver tutorial"
        title="Ver tutorial"
      >
        ?
      </button>

      {mostrarSolicitudes && (
        <div className="modal-backdrop">
          <section className="modal-card modal-card-large request-modal">
            <div className="modal-head request-modal-head">
              <div>
                <p className="eyebrow">Nuevas cuentas</p>
                <h2>Aprobar solicitudes</h2>
                <p className="muted">Revisa los datos, asigna un rol y acepta o rechaza cada cuenta.</p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <TourGuiado variante="encabezado" zIndex={3000} steps={PASOS_TOUR_SOLICITUDES} />
                <button type="button" className="icon-btn" onClick={() => setMostrarSolicitudes(false)}>X</button>
              </div>
            </div>

            <div data-tour="sol-lista" className="request-list">
              {solicitudes.length === 0 ? (
                <p className="muted request-empty">No hay solicitudes pendientes.</p>
              ) : (
                solicitudes.map((solicitud) => {
                  const asig = asignacionDe(solicitud.id);
                  return (
                  <article className="request-row" key={solicitud.id}>
                    <div data-tour="sol-datos" className="request-top">
                      <span className="request-avatar">
                        {(solicitud.nombre || 'U').slice(0, 1)}{(solicitud.apellido || '').slice(0, 1)}
                      </span>
                      <div className="request-data">
                        <strong>{solicitud.nombre} {solicitud.apellido}</strong>
                        <span>RUT: {solicitud.rut}</span>
                        <span>Correo: {solicitud.email || solicitud.correo || (String(solicitud.user || '').includes('@') ? solicitud.user : '-')}</span>
                        <span>Teléfono: {solicitud.telefono || '-'}</span>
                      </div>
                    </div>

                    <div data-tour="sol-rol" style={{ display: 'flex', flexDirection: 'column', gap: 14, width: '100%' }}>
                      {/* Rol */}
                      <div>
                        <strong style={{ fontSize: 13 }}>Rol</strong>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                          {Object.entries(ROLES).filter(([key]) => puedeAsignarRol(rolSesion, key)).map(([key, r]) => {
                            const sel = asig.rol === key;
                            return (
                              <button key={key} type="button" onClick={() => cambiarRol(solicitud.id, key)}
                                className="ps-toggle-btn"
                                style={sel ? { backgroundColor: r.bg, borderColor: r.text } : { borderColor: '#E2E6EA', backgroundColor: '#FAFBFC' }}>
                                <RolIcon rol={key} size={14} color={sel ? r.text : '#7F8C8D'} />
                                <span className="ps-toggle-btn-text" style={{ color: sel ? r.text : '#7F8C8D', fontWeight: sel ? 600 : 400 }}>{etiquetaRol(key)}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Local(es) asignado(s) */}
                      {asig.rol !== ROL_ADMIN && <div>
                        <strong style={{ fontSize: 13 }}>{rolUsaUnSoloLocal(asig.rol) ? 'Local asignado' : 'Locales asignados'}</strong>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                          {LOCALES_LIST.map((loc) => {
                            const col = LOCAL_COLORS[loc];
                            const sel = !!asig.localAsignado?.[loc];
                            return (
                              <button key={loc} type="button" onClick={() => alternarLocal(solicitud.id, loc)}
                                className="ps-toggle-btn"
                                style={sel ? { backgroundColor: col.bg, borderColor: col.text } : { borderColor: '#E2E6EA', backgroundColor: '#FAFBFC' }}>
                                <LocalIcon loc={loc} size={13} color={sel ? col.text : '#7F8C8D'} />
                                <span className="ps-toggle-btn-text" style={{ color: sel ? col.text : '#7F8C8D', fontWeight: sel ? 600 : 400 }}>{LOCAL_LABELS[loc]}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>}

                      {/* Turno (administrador y supervisor no tienen) */}
                      {rolTieneTurno(asig.rol) && (
                        <div>
                          <strong style={{ fontSize: 13 }}>Turno</strong>
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                            {Object.entries(TURNOS).map(([key, tn]) => {
                              const sel = asig.turno === key;
                              return (
                                <button key={key} type="button" onClick={() => actualizarAsignacion(solicitud.id, { turno: key })}
                                  className="ps-toggle-btn"
                                  style={sel ? { backgroundColor: '#2C3E50', borderColor: '#2C3E50' } : { borderColor: '#E2E6EA', backgroundColor: '#FAFBFC' }}>
                                  <TurnoIcon turno={key} size={13} color={sel ? '#FFFFFF' : '#7F8C8D'} />
                                  <span className="ps-toggle-btn-text" style={{ color: sel ? '#FFFFFF' : '#7F8C8D', fontWeight: sel ? 600 : 400 }}>{tn.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    <div data-tour="sol-acciones" className="request-actions">
                      <button className="btn btn-danger" onClick={() => denegarSolicitud(solicitud)}>
                        No aceptar
                      </button>
                      <button className="btn btn-primary" onClick={() => aceptarSolicitud(solicitud)}>
                        Aceptar
                      </button>
                    </div>
                  </article>
                  );
                })
              )}
            </div>

            <div data-tour="sol-botones" className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => notify('Las solicitudes se actualizan en tiempo real.', 'info')}>Actualizar</button>
              <button type="button" className="btn btn-secondary" onClick={() => setMostrarSolicitudes(false)}>Cerrar</button>
            </div>
          </section>
        </div>
      )}

      <PersonalModal
        visible={mostrarUsuarios}
        onClose={() => setMostrarUsuarios(false)}
      />

      <LocalesModal
        visible={mostrarTurnos}
        onClose={() => setMostrarTurnos(false)}
      />
    </main>
  );
}

export default Portal;