import { ROLES_TEMA } from '../theme/tema';
import { useState, useCallback, useMemo, useEffect } from 'react';
import {
  FiSearch, FiX, FiSun, FiMoon, FiCircle, FiLock, FiCalendar,
  FiCheckCircle, FiAlertTriangle, FiClipboard, FiUser, FiList, FiGrid, FiPackage,
} from 'react-icons/fi';
import { FaCrown, FaReceipt, FaMotorcycle, FaHamburger, FaCoffee, FaUsers, FaUserShield } from 'react-icons/fa';
import { useTheme } from '../context/ThemeContext';
import {
  suscribirPersonal,
  crearEmpleado,
  actualizarEmpleado,
  toggleActivoEmpleado,
  suscribirHistorialEmpleado,
  verificarDuplicadosEmpleado,
} from '../controllers/EmpleadoControl';
import { obtenerHorarioLocal } from '../controllers/LocalControl'; // TODO: ajustar la ruta según donde guardes LocalControl.jsx
import { useAuth, estaRealmenteEnLinea } from '../controllers/AuthContext';
import {
  ROLES, TURNOS, LOCALES_LIST, LOCAL_LABELS, LOCAL_COLORS,
  formatearRut, rutValido, localesAsignados, construirLocalAsignado, rolUsaUnSoloLocal, rolTieneTurno,
  normalizarRol, esAdministrador, puedeAsignarRol, etiquetaRol,
} from '../models/authModel';
import {
  registrarCambiosDeCuenta, registrarAltaDeCuenta, suscribirHistorialCambios,
} from '../controllers/HistorialCambiosControl';
import { ETIQUETAS_TIPO_CAMBIO } from '../models/HistorialCambiosModel';
import { normalizarCorreo, quitarBloqueo, suscribirBloqueo } from '../controllers/BloqueoLoginControl';
import AyudaTooltip from '../components/AyudaTooltip';
import SolicitudesTiempoExtra from '../components/SolicitudesTiempoExtra';
import { describirSalida } from '../models/TurnoSesionModel';
import TourGuiado from '../components/TourGuiado';
import '../css/PersonalScreen.css';

// Campos que realmente se editan desde Personal. Al guardar solo se escriben estos, para no
// pisar datos que la persona haya cambiado mientras el modal estaba abierto.
const CAMPOS_EDITABLES_PERSONAL = ['rol', 'localAsignado', 'turno', 'activo', 'restriccionHorario'];

// ─── Breakpoint ───────────────────────────────────────────────────────────────
const DESKTOP_BREAKPOINT = 768;

// ─── Constantes ───────────────────────────────────────────────────────────────
const LOCAL_EMOJI  = { comidaRapida: '🍔', almacen: '📦', cafeteria: '☕' }; // kept for legacy data refs

// Las horas de cada turno ya NO se hardcodean acá: se leen en vivo desde
// LocalControl (turnoDia / turnoNoche de cada local). Esto solo guarda la
// etiqueta e ícono genéricos de cada tipo de turno.
/**
 * Devuelve los locales de un empleado ya en formato array, con fallback al
 * viejo campo singular `local` para datos legados que no tengan `localAsignado`.
 * @param {object} emp
 * @returns {string[]}
 */
function localesDeEmpleado(emp) {
  const asignados = localesAsignados(emp?.localAsignado);
  return asignados.length > 0 ? asignados : (emp?.local ? [emp.local] : []);
}

/**
 * Busca, dentro del mapa de horarios ya cargados (uno por local), el rango
 * hora_inicio–hora_fin correspondiente al turno de un empleado según su
 * primer local asignado.
 * @param {Record<string, import('../models/LocalModel').LocalModel>} horariosLocales
 * @param {object} localAsignado - locales asignados al empleado (se usa el primero en true)
 * @param {'dia'|'noche'} turno
 * @returns {{hora_inicio: string, hora_fin: string}|null}
 */
function obtenerRangoTurno(horariosLocales, localAsignado, turno, rol) {
  if (!turno) return null; // administrador no tiene turno asignado
  const nombreLocal = normalizarRol(rol) === 'delivery' ? 'delivery' : localesAsignados(localAsignado)[0];
  const horarioLocal = horariosLocales?.[nombreLocal];
  if (!horarioLocal) return null;
  const turnoModel = horarioLocal.getTurno(turno === 'noche' ? 'turnoNoche' : 'turnoDia');
  return turnoModel ? { hora_inicio: turnoModel.hora_inicio, hora_fin: turnoModel.hora_fin } : null;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function getInitials(nombre) {
  if (!nombre || typeof nombre !== 'string') return '?';
  return nombre.trim().split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
}

/**
 * Concatena nombre y apellido de un empleado, tolerando que falte alguno
 * (por ejemplo, datos legados sin `apellido`).
 * @param {object} emp
 * @returns {string}
 */
function nombreCompleto(emp) {
  return [emp?.nombre, emp?.apellido].filter(Boolean).join(' ');
}

function formatFecha(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatFechaHora(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Santiago' })
    + ' ' + d.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Santiago' });
}

function usuarioActivo(usuario) {
  return usuario?.activo !== false;
}

function validarNombre(nombre) {
  // Solo letras (incluyendo tildes y ñ), espacios y guiones
  return /^[A-Za-záéíóúÁÉÍÓÚäëïöüÄËÏÖÜñÑ\s\-']+$/.test(nombre.trim()) && nombre.trim().length > 0;
}

function validarTelefono(tel) {
  // Solo dígitos, exactamente 9, debe empezar con 9 — no se permiten letras
  return /^9\d{8}$/.test(tel.trim());
}

function validarEmail(email) {
  // Debe tener @, punto y un dominio válido (ej: usuario@dominio.com)
  return /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(email.trim());
}

// ─── Icon helpers (react-icons en vez de @expo/vector-icons) ─────────────────
export function RolIcon({ rol: rolCrudo, size = 12, color }) {
  const rol = normalizarRol(rolCrudo); // las cuentas antiguas pueden tener 'admin'
  if (rol === 'administrador') return <FaCrown size={size} color={color ?? ROLES_TEMA.administrador.text} />;
  if (rol === 'supervisor')  return <FaUserShield size={size} color={color ?? ROLES_TEMA.supervisor.text} />;
  if (rol === 'delivery')    return <FaMotorcycle size={size} color={color ?? ROLES_TEMA.delivery.text} />;

  if (rol === 'cocinero')    return <FaHamburger size={size} color={color ?? ROLES_TEMA.cocinero.text} />;


  return <FaReceipt size={size} color={color ?? ROLES_TEMA.cajero.text} />;
}

export function TurnoIcon({ turno, size = 12, color = 'var(--color-texto-secundario)' }) {
  if (!turno) return null; // administrador no tiene turno asignado
  if (turno === 'noche') return <FiMoon size={size} color={color} />;
  return <FiSun size={size} color={color} />;
}

export function LocalIcon({ loc, size = 12, color }) {
  if (loc === 'comidaRapida') return <FaHamburger size={size} color={color ?? 'var(--color-info-texto)'} />;
  if (loc === 'almacen')   return <FiPackage size={size} color={color ?? 'var(--color-exito-texto)'} />;
  if (loc === 'cafeteria') return <FaCoffee size={size} color={color ?? 'var(--color-aviso-texto)'} />;
  return null;
}

// ─── Badge ────────────────────────────────────────────────────────────────────
function Badge({ label, level }) {
  const map = {
    critical: { bg: 'var(--color-peligro-fondo)', text: 'var(--color-peligro-texto)' },
    low:      { bg: 'var(--color-aviso-fondo)', text: 'var(--color-aviso-texto)' },
    ok:       { bg: 'var(--color-exito-fondo)', text: 'var(--color-exito-texto)' },
    info:     { bg: 'var(--color-info-fondo)', text: 'var(--color-info-texto)' },
    neutral:  { bg: '#F0F3F4', text: 'var(--color-texto-secundario)' },
  };
  const col = map[level] || map.neutral;
  return (
    <span className="ps-badge" style={{ backgroundColor: col.bg }}>
      <span className="ps-badge-text" style={{ color: col.text }}>{label}</span>
    </span>
  );
}

// Distintivos de la cuenta en la lista: desactivada por el Administrador o bloqueada por intentos fallidos.
function EtiquetasCuenta({ emp, bloqueada }) {
  return (
    <>
      {bloqueada && (
        <span className="ps-badge" title="Superó los intentos permitidos para iniciar sesión"
          style={{ backgroundColor: 'var(--color-peligro-fondo)', color: 'var(--color-peligro-texto)', alignItems: 'center', gap: 4 }}>
          <FiLock size={10} />
          <span className="ps-badge-text">Bloqueada</span>
        </span>
      )}
      {!usuarioActivo(emp) && <Badge label="Desactivada" level="low" />}
    </>
  );
}

// ─── Spinner (equivalente a ActivityIndicator) ───────────────────────────────
function Spinner({ size = 20, color = '#2C3E50' }) {
  return (
    <span
      className="ps-spinner"
      style={{ width: size, height: size, borderColor: `${color}33`, borderTopColor: color }}
    />
  );
}

// ─── Toggle (equivalente a Switch) ────────────────────────────────────────────
function ToggleSwitch({ value, onChange, activeColor = 'var(--color-exito)' }) {
  return (
    <label className="ps-switch">
      <input type="checkbox" checked={!!value} onChange={e => onChange(e.target.checked)} />
      <span className="ps-switch-track" style={{ backgroundColor: value ? activeColor : '#E2E6EA' }}>
        <span className="ps-switch-thumb" />
      </span>
    </label>
  );
}

// ─── Hook: ancho de ventana (equivalente a useWindowDimensions) ──────────────
function useWindowWidth() {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    function onResize() { setWidth(window.innerWidth); }
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return width;
}

// ─── Hook: correos bloqueados por intentos fallidos (solo Administrador) ─────
function useCorreosBloqueados(usuarios, habilitado) {
  const [bloqueados, setBloqueados] = useState(() => new Set());
  // Texto estable: la lista de usuarios cambia seguido por la presencia, los correos no.
  const correos = habilitado
    ? [...new Set(usuarios.map((u) => normalizarCorreo(u.email)).filter(Boolean))].sort().join(' ')
    : '';

  useEffect(() => {
    setBloqueados(new Set());
    if (!correos) return undefined;
    const cancelar = correos.split(' ').map((correo) => suscribirBloqueo(correo, ({ bloqueado }) => {
      setBloqueados((previos) => {
        if (previos.has(correo) === bloqueado) return previos;
        const nuevos = new Set(previos);
        if (bloqueado) nuevos.add(correo); else nuevos.delete(correo);
        return nuevos;
      });
    }));
    return () => cancelar.forEach((fn) => fn());
  }, [correos]);

  return bloqueados;
}

// ─── Componente Historial en tiempo real ─────────────────────────────────────
// Lee desde el nodo externo historialPersonal (filtrado por empleadoId),
// ya no desde usuarios/{empleadoId}/historial.
function HistorialTab({ empleadoId, enLinea, ultimaConexion, colors }) {
  const [historial, setHistorial] = useState([]);
  const [cargando,  setCargando]  = useState(true);

  useEffect(() => {
    if (!empleadoId) return;

    setCargando(true);

    const cancelar = suscribirHistorialEmpleado(empleadoId, (items) => {
      const ordenado = [...items].sort((a, b) =>
        (b.entrada ?? '').localeCompare(a.entrada ?? '')
      );
      setHistorial(ordenado);
      setCargando(false);
    });

    return () => cancelar();
  }, [empleadoId]);

  if (cargando) return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <Spinner size={18} color="var(--color-texto-titulo)" />
      <span style={{ marginTop: 8, color: colors.textSecondary, fontSize: 12 }}>Cargando historial…</span>
    </div>
  );

  return (
    <div>
      <p className="ps-section-label" style={{ color: colors.textSecondary, marginBottom: 10 }}>
        ÚLTIMAS SESIONES · {historial.length}
      </p>
      {historial.length === 0 ? (
        <div className="ps-empty-box" style={{ borderColor: colors.border }}>
          <FiClipboard size={22} color="#BDC3C7" style={{ marginBottom: 6 }} />
          <p className="ps-empty-text" style={{ color: colors.textSecondary }}>Sin historial registrado</p>
        </div>
      ) : (
        <div className="ps-info-table" style={{ borderColor: colors.border }}>
          <div className="ps-info-row" style={{ backgroundColor: '#F8F9FA', borderBottom: `0.5px solid ${colors.border}` }}>
            {['Entrada', 'Salida', 'Turno'].map(h => (
              <span key={h} className="ps-info-key" style={{ color: colors.textSecondary, fontWeight: 700, flex: 1 }}>{h}</span>
            ))}
          </div>
          {historial.map((h, i, arr) => (
            <div key={h.id} className="ps-info-row" style={{ borderBottom: i < arr.length - 1 ? `0.5px solid ${colors.border}` : 'none' }}>
              <span style={{ flex: 1, fontSize: 12, color: 'var(--color-exito-texto)', fontWeight: 600 }}>{h.entrada}</span>
              <span style={{ flex: 1, fontSize: 12, color: h.salida ? colors.textPrimary : 'var(--color-aviso)' }}>
                {h.salida ?? (i === 0 && enLinea
                  ? '⏳ En turno'
                  : `Sin cerrar sesión${i === 0 && ultimaConexion ? ` · última actividad ${formatFechaHora(ultimaConexion)}` : ''}`)}
                {describirSalida(h) && (
                  <small style={{ display: 'block', marginTop: 2, color: colors.textSecondary }}>{describirSalida(h)}</small>
                )}
              </span>
              <div style={{ flex: 1 }}>
                <Badge
                  label={TURNOS[h.turno]?.label ?? h.turno}
                  level={h.turno === 'noche' ? 'info' : 'ok'}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Historial de cambios de la cuenta (usuarios/{uid}/historialCambios) ─────
function HistorialCambiosTab({ empleadoId, colors }) {
  const [registros, setRegistros] = useState([]);
  const [cargando,  setCargando]  = useState(true);
  const [fallo,     setFallo]     = useState(false);

  useEffect(() => {
    if (!empleadoId) return undefined;
    setCargando(true);
    setFallo(false);
    const cancelar = suscribirHistorialCambios(
      empleadoId,
      (items) => { setRegistros(items); setCargando(false); },
      () => { setFallo(true); setCargando(false); },
    );
    return () => cancelar();
  }, [empleadoId]);

  if (cargando) return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <Spinner size={18} color="var(--color-texto-titulo)" />
      <span style={{ marginTop: 8, color: colors.textSecondary, fontSize: 12 }}>Cargando cambios…</span>
    </div>
  );

  if (fallo) return (
    <div className="ps-empty-box" style={{ borderColor: colors.border }}>
      <FiAlertTriangle size={22} color="var(--color-peligro)" style={{ marginBottom: 6 }} />
      <p className="ps-empty-text" style={{ color: colors.textSecondary }}>No se pudo cargar el historial de cambios</p>
    </div>
  );

  return (
    <div>
      <p className="ps-section-label" style={{ color: colors.textSecondary, marginBottom: 10 }}>
        CAMBIOS DE ROL Y ACCESO · {registros.length}
      </p>
      {registros.length === 0 ? (
        <div className="ps-empty-box" style={{ borderColor: colors.border }}>
          <FiClipboard size={22} color="#BDC3C7" style={{ marginBottom: 6 }} />
          <p className="ps-empty-text" style={{ color: colors.textSecondary }}>Aún no hay cambios de rol o acceso registrados</p>
        </div>
      ) : (
        registros.map((r) => (
          <div key={r.id} className="ps-info-table" style={{ borderColor: colors.border, marginBottom: 10 }}>
            <div className="ps-info-row" style={{ backgroundColor: '#F8F9FA', borderBottom: `0.5px solid ${colors.border}`, flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: colors.textPrimary }}>
                {ETIQUETAS_TIPO_CAMBIO[r.tipo] ?? 'Cambio'} · {formatFechaHora(r.fecha)}
              </span>
              <span style={{ fontSize: 11, color: colors.textSecondary }}>
                Por {r.realizadoPor?.nombre ?? 'Desconocido'}{r.realizadoPor?.rol ? ` (${etiquetaRol(r.realizadoPor.rol)})` : ''}
              </span>
            </div>
            {(r.cambios ?? []).map((c, i, arr) => (
              <div key={`${c.campo}-${i}`} className="ps-info-row" style={{ borderBottom: i < arr.length - 1 ? `0.5px solid ${colors.border}` : 'none' }}>
                <span className="ps-info-key" style={{ color: colors.textSecondary }}>{c.etiqueta}</span>
                <span className="ps-info-val" style={{ color: colors.textPrimary }}>
                  {c.anterior} → <b>{c.nuevo}</b>
                </span>
              </div>
            ))}
          </div>
        ))
      )}
    </div>
  );
}

// ─── Modal: Detalle / Editar empleado ────────────────────────────────────────
// Aviso de cuenta bloqueada por intentos fallidos, con el botón para desbloquearla (solo Administrador).
function AvisoCuentaBloqueada({ correo }) {
  const [bloqueada, setBloqueada] = useState(false);
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setBloqueada(false);
    setError('');
    return suscribirBloqueo(correo, (estado) => setBloqueada(estado.bloqueado));
  }, [correo]);

  if (!bloqueada) return null;

  async function desbloquear() {
    setProcesando(true);
    setError('');
    try {
      await quitarBloqueo(correo);
      setBloqueada(false);
    } catch (err) {
      console.error('No se pudo desbloquear la cuenta:', err);
      setError('No se pudo desbloquear la cuenta. Intenta de nuevo.');
    } finally {
      setProcesando(false);
    }
  }

  return (
    <div role="alert" className="ps-row" style={{
      gap: 12, flexWrap: 'wrap', marginBottom: 14, padding: 12, borderRadius: 10,
      backgroundColor: 'var(--color-peligro-fondo)', color: 'var(--color-peligro-texto)',
    }}>
      <FiLock size={18} />
      <div style={{ flex: 1, minWidth: 180 }}>
        <p style={{ margin: 0, fontSize: 13, fontWeight: 700 }}>Cuenta bloqueada</p>
        <p style={{ margin: 0, fontSize: 12 }}>Superó los intentos permitidos para iniciar sesión.</p>
        {error && <p style={{ margin: '4px 0 0', fontSize: 12, fontWeight: 600 }}>{error}</p>}
      </div>
      <button type="button" className="ps-toggle-btn" onClick={desbloquear} disabled={procesando}
        style={{ borderColor: 'var(--color-peligro)', backgroundColor: 'var(--color-peligro)' }}>
        <span className="ps-toggle-btn-text" style={{ color: '#FFFFFF', fontWeight: 600 }}>
          {procesando ? 'Desbloqueando…' : 'Desbloquear cuenta'}
        </span>
      </button>
    </div>
  );
}

// Aviso de cuenta desactivada, con el botón para volver a activarla (solo Administrador).
function AvisoCuentaDesactivada({ onActivar }) {
  const [procesando, setProcesando] = useState(false);

  async function activar() {
    setProcesando(true);
    await onActivar();
    setProcesando(false);
  }

  return (
    <div role="status" className="ps-row" style={{
      gap: 12, flexWrap: 'wrap', marginBottom: 14, padding: 12, borderRadius: 10,
      backgroundColor: 'var(--color-aviso-fondo)', color: 'var(--color-aviso-texto)',
    }}>
      <FiAlertTriangle size={18} />
      <div style={{ flex: 1, minWidth: 180 }}>
        <p style={{ margin: 0, fontSize: 13, fontWeight: 700 }}>Cuenta desactivada</p>
        <p style={{ margin: 0, fontSize: 12 }}>Esta persona no puede iniciar sesión.</p>
      </div>
      <button type="button" className="ps-toggle-btn" onClick={activar} disabled={procesando}
        style={{ borderColor: 'var(--color-exito)', backgroundColor: 'var(--color-exito)' }}>
        <span className="ps-toggle-btn-text" style={{ color: '#FFFFFF', fontWeight: 600 }}>
          {procesando ? 'Activando…' : 'Activar cuenta'}
        </span>
      </button>
    </div>
  );
}

function ModalEmpleado({ empleado, visible, onClose, onGuardar, onDesactivar, esNuevo, esAdmin, verificarDuplicados, horariosLocales }) {
  const { colors } = useTheme();
  const { usuario: usuarioSesion } = useAuth();
  const rolSesion = normalizarRol(usuarioSesion?.rol); // define qué roles puede asignar esta sesión
  const rolOriginal = esNuevo ? null : normalizarRol(empleado?.rol);

  const EMPTY = {
    nombre: '', apellido: '', rut: '', rol: 'cajero', localAsignado: construirLocalAsignado(['comidaRapida']), turno: 'dia',
    telefono: '', email: '', fechaIngreso: new Date().toISOString().split('T')[0],
    activo: true, restriccionHorario: true, ultimaConexion: null,
  };

  const [form,     setForm]     = useState(esNuevo ? EMPTY : {
    ...EMPTY,       // garantiza que ningún campo sea undefined
    ...empleado,    // sobreescribe con los datos reales del empleado
    rol: normalizarRol(empleado?.rol) || EMPTY.rol,
  });
  const [errors,   setErrors]   = useState({});
  const [guardado, setGuardado] = useState(false);
  const [tab,      setTab]      = useState('datos'); // 'datos' | 'acceso' | 'historial'
  const [subHistorial, setSubHistorial] = useState('sesiones'); // 'sesiones' | 'cambios'

  // Resetear form al abrir
  useEffect(() => {
    if (visible) {
      setForm(esNuevo ? EMPTY : {
        ...EMPTY,     // garantiza que ningún campo sea undefined
        ...empleado,  // sobreescribe con los datos reales del empleado
        rol: normalizarRol(empleado?.rol) || EMPTY.rol,
      });
      setErrors({});
      setGuardado(false);
      setTab('datos');
      setSubHistorial('sesiones');
    }
  }, [visible, esNuevo, empleado?.id]);

  function set(key, val) { setForm(p => ({ ...p, [key]: val })); }

  // Cambia el rol del formulario y deja los locales coherentes con el nuevo rol
  // (los roles de un solo local conservan como máximo uno). El turno lo ajusta el efecto de form.rol.
  function cambiarRol(rol) {
    setForm(p => {
      let locales = localesAsignados(p.localAsignado);
      if (rolUsaUnSoloLocal(rol) && locales.length > 1) locales = locales.slice(0, 1);
      return { ...p, rol, localAsignado: construirLocalAsignado(locales) };
    });
  }

  // Administrador y supervisor no tienen turno (login sin restricción horaria por turno):
  // si cambia a uno de esos roles se limpia el turno a null, y si pasa a un rol con
  // turno (cajero/cocinero/delivery) y no tiene turno, se le asigna uno por defecto.
  useEffect(() => {
    if (!rolTieneTurno(form.rol)) {
      if (form.turno !== null) set('turno', null);
    } else if (!form.turno) {
      set('turno', 'dia');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.rol]);

  async function handleGuardar() {
    const e = {};

    // Jerarquía de roles: solo se valida si el rol es nuevo o cambió (no bloquea editar otros datos).
    if (form.rol !== rolOriginal && !puedeAsignarRol(rolSesion, form.rol)) {
      e.rol = form.rol === 'supervisor'
        ? 'Solo un administrador puede asignar el rol de supervisor'
        : 'No tienes permisos para asignar este rol';
    }

    if (esNuevo) {
      // Validaciones completas solo al crear
      if (!form.nombre.trim()) {
        e.nombre = 'El nombre es requerido';
      } else if (!validarNombre(form.nombre)) {
        e.nombre = 'El nombre no debe contener números ni caracteres especiales';
      }
      if (!form.apellido.trim()) {
        e.apellido = 'El apellido es requerido';
      } else if (!validarNombre(form.apellido)) {
        e.apellido = 'El apellido no debe contener números ni caracteres especiales';
      }
      if (!form.rut.trim()) {
        e.rut = 'El RUT es obligatorio.';
      } else if (!rutValido(form.rut)) {
        e.rut = 'RUT no válido. Revisa el formato y el dígito verificador.';
      }
      if (!form.email.trim()) {
        e.email = 'El correo electrónico es obligatorio.';
      } else if (!validarEmail(form.email)) {
        e.email = 'Ingresa un correo electrónico válido (por ejemplo: nombre@empresa.cl).';
      }
      if (!form.telefono.trim()) {
        e.telefono = 'El teléfono es obligatorio.';
      } else if (!validarTelefono(form.telefono)) {
        e.telefono = 'Debe comenzar con 9 y tener exactamente 9 dígitos, sin letras.';
      }

      if ((form.rol === 'cajero' || form.rol === 'delivery' || form.rol === 'cocinero') && !localesAsignados(form.localAsignado).length) {
        e.locales = form.rol === 'cajero'
          ? 'El cajero debe tener un local'
          : form.rol === 'delivery'
            ? 'El delivery debe tener un local'
            : 'El usuario debe tener un local';
      }

      // Verificar duplicados en BD solo si el formato de rut y email es válido
      if (!e.rut && !e.email && verificarDuplicados) {
        const dupes = await verificarDuplicados(form.rut, form.email);
        if (dupes.error) {
          e.rut = 'No se pudo comprobar si el RUT está registrado. Inténtalo nuevamente.';
        } else {
          if (dupes.rut)   e.rut   = 'Ya existe una cuenta o solicitud con este RUT.';
          if (dupes.email) e.email = 'Ya existe una cuenta o solicitud con este correo electrónico.';
        }
      }
    } else {
      // Al editar solo validar locales si es cajero o delivery

      if ((form.rol === 'cajero' || form.rol === 'delivery' || form.rol === 'cocinero') && !localesAsignados(form.localAsignado).length) {
        e.locales = form.rol === 'cajero'
          ? 'El cajero debe tener un local'
          : form.rol === 'delivery'
            ? 'El delivery debe tener un local'
            : 'El usuario debe tener un local';
      }
    }

    setErrors(e);
    if (Object.keys(e).length > 0) return;

    const nuevo = { ...form, id: esNuevo ? null : form.id, localAsignado: form.localAsignado ?? {} };
    const passwordTemporal = esNuevo
      ? Math.random().toString(36).slice(-8) + Math.random().toString(36).slice(-4).toUpperCase() + '!'
      : null;
    const ok = await onGuardar(nuevo, passwordTemporal);
    if (ok) {
      if (esNuevo) {
        onClose();
      } else {
        // Mostrar confirmación y cerrar tras 1.5 s
        setGuardado(true);
        setTimeout(() => { setGuardado(false); onClose(); }, 1500);
      }
    }
  }

  if (!visible) return null;

  const rangoTurnoActual = obtenerRangoTurno(horariosLocales, form.localAsignado, form.turno, form.rol);
  const rangoTurnoEmpleado = obtenerRangoTurno(horariosLocales, empleado?.localAsignado, empleado?.turno, empleado?.rol);
  const TABS_MODAL = [
    { id: 'datos',    label: 'Datos' },
    ...(esAdmin && !esNuevo ? [{ id: 'acceso', label: 'Acceso' }] : []),
    ...(!esNuevo ? [{ id: 'historial', label: 'Historial' }] : []),
  ];

  return (
    <div className="ps-sheet-overlay" onClick={onClose}>
      <div className="ps-sheet" style={{ backgroundColor: colors.surface }} onClick={e => e.stopPropagation()}>

        {/* Handle */}
        <div className="ps-handle" />

        {/* Header */}
        <div className="ps-row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
          <p className="ps-modal-title" style={{ color: colors.textPrimary }}>
            {esNuevo ? '+ Nuevo empleado' : `${form.nombre} ${form.apellido ?? ''}`.trim()}
          </p>
          <button className="ps-close-btn ps-reset-btn" onClick={onClose} type="button">
            <FiX size={20} color="var(--color-texto-secundario)" />
          </button>
        </div>

        {/* Tabs internos */}
        <div className="ps-tab-bar" style={{ borderBottomColor: colors.border, marginBottom: 14 }}>
          {TABS_MODAL.map(t => (
            <button key={t.id} type="button" onClick={() => setTab(t.id)}
              className={`ps-tab ${tab === t.id ? 'ps-tab-active' : ''}`}>
              <span className="ps-tab-text" style={{ color: tab === t.id ? colors.textPrimary : colors.textSecondary, fontWeight: tab === t.id ? 600 : 400 }}>
                {t.label}
              </span>
            </button>
          ))}
        </div>

        <div className="ps-scroll" style={{ flex: 1, minHeight: 0 }}>

          {esAdmin && !esNuevo && <AvisoCuentaBloqueada correo={empleado.email} />}
          {esAdmin && !esNuevo && !usuarioActivo(empleado) && (
            <AvisoCuentaDesactivada onActivar={async () => {
              // El formulario también se actualiza, para que "Guardar cambios" no la vuelva a desactivar.
              if (await onDesactivar(empleado.id)) set('activo', true);
            }} />
          )}

          {/* ── TAB DATOS ── */}
          {tab === 'datos' && (
            <div>

              {esNuevo ? (
                /* ── FORMULARIO (solo al crear) ── */
                <>
                  {/* Nombre */}
                  <div className="ps-form-group">
                    <label className="ps-form-label" style={{ color: colors.textPrimary }}>Nombre <span style={{ color: 'var(--color-peligro)' }}>*</span></label>
                    <input
                      className={`ps-input ${errors.nombre ? 'ps-input-error' : ''}`}
                      placeholder="Ej: María"
                      value={form.nombre}
                      onChange={e => set('nombre', e.target.value)}
                    />
                    {errors.nombre && <p className="ps-error-text">{errors.nombre}</p>}
                  </div>

                  {/* Apellido */}
                  <div className="ps-form-group">
                    <label className="ps-form-label" style={{ color: colors.textPrimary }}>Apellido <span style={{ color: 'var(--color-peligro)' }}>*</span></label>
                    <input
                      className={`ps-input ${errors.apellido ? 'ps-input-error' : ''}`}
                      placeholder="Ej: González"
                      value={form.apellido}
                      onChange={e => set('apellido', e.target.value)}
                    />
                    {errors.apellido && <p className="ps-error-text">{errors.apellido}</p>}
                  </div>

                  {/* RUT */}
                  <div className="ps-form-group">
                    <label className="ps-form-label" style={{ color: colors.textPrimary }}>
                      RUT <span style={{ color: 'var(--color-peligro)' }}>*</span>
                      <AyudaTooltip texto="Escribe tu RUT; los puntos y el guion se agregan automáticamente." />
                    </label>
                    <input
                      className={`ps-input ${errors.rut ? 'ps-input-error' : ''}`}
                      placeholder="12.345.678-9"
                      value={form.rut}
                      onChange={e => set('rut', formatearRut(e.target.value))}
                    />
                    {errors.rut && <p className="ps-error-text">{errors.rut}</p>}
                  </div>

                  {/* Teléfono + Email */}
                  <div className="ps-row" style={{ gap: 10, alignItems: 'flex-start' }}>
                    <div className="ps-form-group" style={{ flex: 1 }}>
                      <label className="ps-form-label" style={{ color: colors.textPrimary }}>Teléfono <span style={{ color: 'var(--color-peligro)' }}>*</span></label>
                      <input
                        className={`ps-input ${errors.telefono ? 'ps-input-error' : ''}`}
                        placeholder="9 1234 5678"
                        value={form.telefono}
                        onChange={e => set('telefono', e.target.value)}
                        type="tel"
                      />
                      {errors.telefono && <p className="ps-error-text">{errors.telefono}</p>}
                    </div>
                    <div className="ps-form-group" style={{ flex: 1 }}>
                      <label className="ps-form-label" style={{ color: colors.textPrimary }}>Email <span style={{ color: 'var(--color-peligro)' }}>*</span></label>
                      <input
                        className={`ps-input ${errors.email ? 'ps-input-error' : ''}`}
                        placeholder="correo@empresa.cl"
                        value={form.email}
                        onChange={e => set('email', e.target.value)}
                        type="email"
                        autoCapitalize="none"
                      />
                      {errors.email && <p className="ps-error-text">{errors.email}</p>}
                    </div>
                  </div>

                  {/* Fecha ingreso — autocompleta con hoy */}
                  <div className="ps-form-group ps-row" style={{ gap: 8, backgroundColor: 'var(--color-exito-fondo)', borderRadius: 9, padding: 10 }}>
                    <FiCalendar size={14} color="var(--color-exito-texto)" />
                    <span style={{ fontSize: 13, color: 'var(--color-exito-texto)' }}>Fecha de ingreso: <span style={{ fontWeight: 700 }}>{form.fechaIngreso}</span></span>
                  </div>

                  {/* Rol */}
                  <div className="ps-form-group">
                    <label className="ps-form-label" style={{ color: colors.textPrimary }}>
                      Rol <span style={{ color: 'var(--color-peligro)' }}>*</span>
                      <AyudaTooltip texto="El rol define qué ve después: Cajero, Cocinero y Delivery eligen un solo local; Administrador y Supervisor pueden elegir varios." />
                    </label>
                    <div className="ps-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                      {Object.entries(ROLES).filter(([key]) => key === rolOriginal || puedeAsignarRol(rolSesion, key)).map(([key, r]) => (
                        <button key={key} type="button" onClick={() => cambiarRol(key)}
                          className="ps-toggle-btn"
                          style={form.rol === key
                            ? { backgroundColor: r.bg, borderColor: r.text }
                            : { borderColor: '#E2E6EA', backgroundColor: 'var(--color-superficie-suave)' }
                          }>
                          <RolIcon rol={key} size={14} color={form.rol === key ? r.text : 'var(--color-texto-secundario)'} />
                          <span className="ps-toggle-btn-text" style={{ color: form.rol === key ? r.text : 'var(--color-texto-secundario)', fontWeight: form.rol === key ? 600 : 400 }}>
                            {etiquetaRol(key)}
                          </span>
                        </button>
                      ))}
                    </div>
                    {errors.rol && <p className="ps-error-text">{errors.rol}</p>}
                  </div>

                  {/* Locales */}

                  {ROLES[form.rol] && (
                    <div className="ps-form-group">
                      <label className="ps-form-label" style={{ color: colors.textPrimary }}>
                        {rolUsaUnSoloLocal(form.rol) ? 'Local asignado' : 'Locales asignados'}{' '}
                        <span style={{ color: 'var(--color-peligro)' }}>*</span>
                      </label>
                      <div className="ps-row" style={{ gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                        {LOCALES_LIST.map(loc => {
                          const col = LOCAL_COLORS[loc];
                          const sel = !!form.localAsignado?.[loc];
                          return (
                            <button key={loc} type="button"
                              onClick={() => {
                                if (rolUsaUnSoloLocal(form.rol)) {
                                  set('localAsignado', construirLocalAsignado([loc]));
                                } else {
                                  const actuales = localesAsignados(form.localAsignado);
                                  const nuevos = sel ? actuales.filter(l => l !== loc) : [...actuales, loc];
                                  set('localAsignado', construirLocalAsignado(nuevos));
                                }
                              }}
                              className="ps-toggle-btn"
                              style={sel ? { backgroundColor: col.bg, borderColor: col.text }
                                          : { borderColor: '#E2E6EA', backgroundColor: 'var(--color-superficie-suave)' }}>
                              <LocalIcon loc={loc} size={13} color={sel ? col.text : 'var(--color-texto-secundario)'} />
                              <span className="ps-toggle-btn-text" style={{ color: sel ? col.text : 'var(--color-texto-secundario)', fontWeight: sel ? 600 : 400 }}>
                                {LOCAL_LABELS[loc]}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                      {errors.locales && <p className="ps-error-text">{errors.locales}</p>}
                    </div>
                  )}

                  {/* Turno — solo aplica a cajero/cocinero/delivery; administrador y supervisor quedan sin turno (null) */}

                  {rolTieneTurno(form.rol) && (
                    <div className="ps-form-group">
                      <label className="ps-form-label" style={{ color: colors.textPrimary }}>Turno</label>
                      <div className="ps-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                        {Object.entries(TURNOS).map(([key, t]) => {
                          const rango = obtenerRangoTurno(horariosLocales, form.localAsignado, key, form.rol);
                          return (
                            <button key={key} type="button" onClick={() => set('turno', key)}
                              className="ps-toggle-btn"
                              style={form.turno === key
                                ? { backgroundColor: 'var(--color-texto-titulo)', borderColor: 'var(--color-texto-titulo)' }
                                : { borderColor: '#E2E6EA', backgroundColor: 'var(--color-superficie-suave)' }
                              }>
                              <TurnoIcon turno={key} size={13} color={form.turno === key ? '#FFFFFF' : 'var(--color-texto-secundario)'} />
                              <span className="ps-toggle-btn-text" style={{ color: form.turno === key ? '#FFFFFF' : 'var(--color-texto-secundario)', fontWeight: form.turno === key ? 600 : 400 }}>
                                {t.label}{rango ? ` · ${rango.hora_inicio}–${rango.hora_fin}` : ''}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                      {!localesAsignados(form.localAsignado).length && (
                        <p className="ps-error-text" style={{ color: 'var(--color-texto-secundario)' }}>
                          Selecciona un local para ver el horario de cada turno.
                        </p>
                      )}
                    </div>
                  )}
                </>
              ) : (
                /* ── SOLO LECTURA (al ver empleado existente) ── */
                <>
                  {/* Avatar + nombre */}
                  <div className="ps-col" style={{ alignItems: 'center', paddingTop: 16, paddingBottom: 16, gap: 8 }}>
                    {(() => {
                      const r = ROLES[normalizarRol(empleado?.rol)] ?? { bg: '#F0F3F4', text: 'var(--color-texto-secundario)' };
                      return (
                        <div className="ps-avatar-sm" style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: r.bg }}>
                          <span className="ps-avatar-sm-text" style={{ color: r.text, fontSize: 20 }}>{getInitials(`${empleado?.nombre ?? ''} ${empleado?.apellido ?? ''}`)}</span>
                        </div>
                      );
                    })()}
                    <p style={{ fontSize: 17, fontWeight: 700, color: colors.textPrimary, margin: 0 }}>{`${empleado?.nombre ?? ''} ${empleado?.apellido ?? ''}`.trim()}</p>
                    <span className="ps-mini-chip ps-row" style={{ backgroundColor: ROLES[normalizarRol(empleado?.rol)]?.bg ?? '#F0F3F4', gap: 4 }}>
                      <RolIcon rol={empleado?.rol} size={11} color={ROLES[normalizarRol(empleado?.rol)]?.text ?? 'var(--color-texto-secundario)'} />
                      <span className="ps-mini-chip-text" style={{ color: ROLES[normalizarRol(empleado?.rol)]?.text ?? 'var(--color-texto-secundario)' }}>
                        {etiquetaRol(empleado?.rol)}
                      </span>
                    </span>
                  </div>

                  {/* Tabla de datos */}
                  <div className="ps-info-table" style={{ borderColor: colors.border }}>
                    {[
                      { key: 'RUT',            val: empleado?.rut },
                      { key: 'Email',          val: empleado?.email },
                      { key: 'Teléfono',       val: empleado?.telefono },
                      { key: 'Fecha ingreso',  val: formatFecha(empleado?.fechaIngreso) },
                      // El administrador no tiene turno asignado (queda null)
                      ...(rolTieneTurno(empleado?.rol)
                        ? [{ key: 'Turno', val: TURNOS[empleado?.turno]?.label ?? empleado?.turno }]
                        : []),
                    ].map((r, i, arr) => (
                      <div key={r.key} className="ps-info-row" style={{ borderBottom: i < arr.length - 1 ? `0.5px solid ${colors.border}` : 'none' }}>
                        <span className="ps-info-key" style={{ color: colors.textSecondary }}>{r.key}</span>
                        {r.key === 'Turno' ? (
                          <div className="ps-row" style={{ gap: 5 }}>
                            <TurnoIcon turno={empleado?.turno} size={12} color={colors.textPrimary} />
                            <span className="ps-info-val" style={{ color: colors.textPrimary }}>
                              {r.val ?? '—'}
                              {rangoTurnoEmpleado ? ` · ${rangoTurnoEmpleado.hora_inicio}–${rangoTurnoEmpleado.hora_fin}` : ''}
                            </span>
                          </div>
                        ) : (
                          <span className="ps-info-val" style={{ color: colors.textPrimary }}>{r.val ?? '—'}</span>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Locales */}
                  {localesAsignados(empleado?.localAsignado).length > 0 && (
                    <div style={{ marginTop: 14 }}>
                      <p className="ps-section-label" style={{ color: colors.textSecondary, marginBottom: 8 }}>LOCALES ASIGNADOS</p>
                      <div className="ps-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                        {localesAsignados(empleado?.localAsignado).map(loc => {
                          const col = LOCAL_COLORS[loc];
                          return (
                            <span key={loc} className="ps-mini-chip ps-row" style={{ backgroundColor: col?.bg, gap: 4 }}>
                              <LocalIcon loc={loc} size={11} color={col?.text} />
                              <span className="ps-mini-chip-text" style={{ color: col?.text }}>{LOCAL_LABELS[loc]}</span>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}

            </div>
          )}

          {/* ── TAB ACCESO — solo visible para rol admin ── */}
          {tab === 'acceso' && esAdmin && (
            <div>

              {/* ── Actividad rápida ── */}
              {!esNuevo && (
                <>
                  <p className="ps-section-label" style={{ color: colors.textSecondary, marginBottom: 8 }}>ACTIVIDAD</p>
                  <div className="ps-info-table" style={{ borderColor: colors.border, marginBottom: 16 }}>
                    {[
                      { key: 'Hora ultimo inicio sesión', val: formatFechaHora(empleado.ultimaConexion), isStatus: false },
                      { key: 'Estado sesión', val: estaRealmenteEnLinea(empleado) ? 'En línea' : 'Desconectado', isStatus: true, online: estaRealmenteEnLinea(empleado) },
                      { key: 'Fecha ingreso',   val: formatFecha(empleado.fechaIngreso), isStatus: false },
                    ].map((r, i, arr) => (
                      <div key={r.key} className="ps-info-row" style={{ borderBottom: i < arr.length - 1 ? `0.5px solid ${colors.border}` : 'none' }}>
                        <span className="ps-info-key" style={{ color: colors.textSecondary }}>{r.key}</span>
                        {r.isStatus ? (
                          <div className="ps-row" style={{ gap: 5 }}>
                            <FiCircle size={8} color={r.online ? 'var(--color-exito)' : '#BDC3C7'} />
                            <span className="ps-info-val" style={{ color: r.online ? 'var(--color-exito)' : colors.textPrimary }}>{r.val}</span>
                          </div>
                        ) : (
                          <span className="ps-info-val" style={{ color: colors.textPrimary }}>{r.val}</span>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}

              {/* ── Rol de la cuenta (solo administrador) ── */}
              <p className="ps-section-label" style={{ color: colors.textSecondary, marginBottom: 8 }}>ROL DE LA CUENTA</p>
              <div className="ps-switch-row ps-col" style={{ borderColor: colors.border, alignItems: 'flex-start', gap: 10 }}>
                <p className="ps-switch-sub" style={{ color: colors.textSecondary, margin: 0 }}>
                  {rolOriginal && form.rol !== rolOriginal
                    ? `Cambiará de ${etiquetaRol(rolOriginal)} a ${etiquetaRol(form.rol)} al guardar. Quedará registrado en Historial › Cambios de rol y acceso.`
                    : 'Cambia el rol de esta cuenta. El cambio queda registrado en Historial › Cambios de rol y acceso.'}
                </p>
                <div className="ps-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  {Object.entries(ROLES).filter(([key]) => key === rolOriginal || puedeAsignarRol(rolSesion, key)).map(([key, r]) => (
                    <button key={key} type="button" onClick={() => cambiarRol(key)}
                      className="ps-toggle-btn"
                      style={form.rol === key
                        ? { backgroundColor: r.bg, borderColor: r.text }
                        : { borderColor: '#E2E6EA', backgroundColor: 'var(--color-superficie-suave)' }
                      }>
                      <RolIcon rol={key} size={14} color={form.rol === key ? r.text : 'var(--color-texto-secundario)'} />
                      <span className="ps-toggle-btn-text" style={{ color: form.rol === key ? r.text : 'var(--color-texto-secundario)', fontWeight: form.rol === key ? 600 : 400 }}>
                        {etiquetaRol(key)}
                      </span>
                    </button>
                  ))}
                </div>
                {errors.rol && <p className="ps-error-text">{errors.rol}</p>}
              </div>

              {/* ── Cuenta activa ── */}
              <p className="ps-section-label" style={{ color: colors.textSecondary, marginBottom: 8 }}>CAMBIOS RÁPIDOS</p>
              <div className="ps-switch-row" style={{ borderColor: colors.border }}>
                <div style={{ flex: 1 }}>
                  <p className="ps-switch-label" style={{ color: colors.textPrimary, margin: 0 }}>Cuenta activa</p>
                  <p className="ps-switch-sub" style={{ color: colors.textSecondary, margin: 0 }}>
                    El empleado puede iniciar sesión en la plataforma
                  </p>
                </div>
                <ToggleSwitch value={form.activo} onChange={v => set('activo', v)} activeColor="var(--color-exito)" />
              </div>

              {/* ── Restricción horario ── */}
              <div className="ps-switch-row" style={{ borderColor: colors.border }}>
                <div style={{ flex: 1 }}>
                  <p className="ps-switch-label" style={{ color: colors.textPrimary, margin: 0 }}>Restringir acceso por horario</p>
                  <p className="ps-switch-sub" style={{ color: colors.textSecondary, margin: 0 }}>
                    Solo permite login durante el turno ({rangoTurnoActual ? `${rangoTurnoActual.hora_inicio}–${rangoTurnoActual.hora_fin}` : (!rolTieneTurno(form.rol) ? 'sin turno asignado' : 'sin local asignado')})
                  </p>
                </div>
                <ToggleSwitch value={form.restriccionHorario} onChange={v => set('restriccionHorario', v)} activeColor="var(--color-info)" />
              </div>

              {/* ── Turno — solo aplica a cajero/delivery; administrador no tiene turno ── */}
              {rolTieneTurno(form.rol) ? (
                <div className="ps-switch-row ps-col" style={{ borderColor: colors.border, alignItems: 'flex-start', gap: 10 }}>
                  <p className="ps-switch-label" style={{ color: colors.textPrimary, margin: 0 }}>Turno</p>
                  <div className="ps-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    {Object.entries(TURNOS).map(([key, t]) => {
                      const rango = obtenerRangoTurno(horariosLocales, form.localAsignado, key, form.rol);
                      return (
                        <button key={key} type="button" onClick={() => set('turno', key)}
                          className="ps-toggle-btn"
                          style={form.turno === key
                            ? { backgroundColor: 'var(--color-texto-titulo)', borderColor: 'var(--color-texto-titulo)' }
                            : { borderColor: '#E2E6EA', backgroundColor: 'var(--color-superficie-suave)' }
                          }>
                          <TurnoIcon turno={key} size={13} color={form.turno === key ? '#FFFFFF' : 'var(--color-texto-secundario)'} />
                          <span className="ps-toggle-btn-text" style={{ color: form.turno === key ? '#FFFFFF' : 'var(--color-texto-secundario)', fontWeight: form.turno === key ? 600 : 400 }}>
                            {t.label}{rango ? ` · ${rango.hora_inicio}–${rango.hora_fin}` : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="ps-switch-row" style={{ borderColor: colors.border }}>
                  <div style={{ flex: 1 }}>
                    <p className="ps-switch-label" style={{ color: colors.textPrimary, margin: 0 }}>Turno</p>
                    <p className="ps-switch-sub" style={{ color: colors.textSecondary, margin: 0 }}>
                      Administradores y supervisores no tienen turno asignado
                    </p>
                  </div>
                </div>
              )}

              {/* ── Locales ── */}
              <div className="ps-switch-row ps-col" style={{ borderColor: colors.border, alignItems: 'flex-start', gap: 10 }}>
                <div>
                  <p className="ps-switch-label" style={{ color: colors.textPrimary, margin: 0 }}>Locales asignados</p>
                  <p className="ps-switch-sub" style={{ color: colors.textSecondary, margin: 0 }}>
                    {rolUsaUnSoloLocal(form.rol) ? 'Este rol gestiona un solo local' : 'Este rol puede gestionar varios locales'}
                  </p>
                </div>
                <div className="ps-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  {LOCALES_LIST.map(loc => {
                    const col = LOCAL_COLORS[loc];
                    const sel = !!form.localAsignado?.[loc];
                    function toggleLocal() {
                      if (rolUsaUnSoloLocal(form.rol)) {
                        set('localAsignado', construirLocalAsignado([loc]));
                      } else {
                        const actuales = localesAsignados(form.localAsignado);
                        const nuevos = sel ? actuales.filter(l => l !== loc) : [...actuales, loc];
                        set('localAsignado', construirLocalAsignado(nuevos));
                      }
                    }
                    return (
                      <button key={loc} type="button" onClick={toggleLocal}
                        className="ps-toggle-btn"
                        style={sel ? { backgroundColor: col.bg, borderColor: col.text }
                                    : { borderColor: '#E2E6EA', backgroundColor: 'var(--color-superficie-suave)' }}>
                        <LocalIcon loc={loc} size={13} color={sel ? col.text : 'var(--color-texto-secundario)'} />
                        <span className="ps-toggle-btn-text" style={{ color: sel ? col.text : 'var(--color-texto-secundario)', fontWeight: sel ? 600 : 400 }}>
                          {LOCAL_LABELS[loc]}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {errors.locales && <p className="ps-error-text">{errors.locales}</p>}
              </div>

            </div>
          )}

          {/* ── TAB HISTORIAL — se carga en tiempo real desde Firebase ── */}
          {tab === 'historial' && !esNuevo && (
            <div>
              {/* Solo el administrador ve los cambios de rol y acceso; el supervisor solo ve las sesiones. */}
              {esAdmin && <div className="ps-row" style={{ gap: 8, marginBottom: 12 }}>
                {[{ id: 'sesiones', label: 'Sesiones' }, { id: 'cambios', label: 'Cambios de rol y acceso' }].map(t => (
                  <button key={t.id} type="button" onClick={() => setSubHistorial(t.id)}
                    className="ps-filter-chip"
                    style={{
                      borderColor: subHistorial === t.id ? 'var(--color-texto-titulo)' : colors.border,
                      backgroundColor: subHistorial === t.id ? 'var(--color-texto-titulo)' : 'transparent',
                    }}>
                    <span className="ps-filter-chip-text" style={{ color: subHistorial === t.id ? '#FFFFFF' : colors.textSecondary }}>{t.label}</span>
                  </button>
                ))}
              </div>}
              {!esAdmin || subHistorial === 'sesiones'
                ? <HistorialTab empleadoId={empleado.id} enLinea={estaRealmenteEnLinea(empleado)} ultimaConexion={empleado.ultimaConexion} colors={colors} />
                : <HistorialCambiosTab empleadoId={empleado.id} colors={colors} />}
            </div>
          )}

        </div>

        {/* Confirmación de guardado */}
        {guardado && (
          <div className="ps-row" style={{ backgroundColor: 'var(--color-exito-fondo)', borderRadius: 9, padding: 10, marginTop: 12, gap: 8 }}>
            <FiCheckCircle size={15} color="var(--color-exito-texto)" />
            <span style={{ fontSize: 13, color: 'var(--color-exito-texto)', fontWeight: 600 }}>Cambios guardados correctamente</span>
          </div>
        )}

        {/* Botones footer */}
        <div className="ps-row" style={{ gap: 10, marginTop: 16 }}>
          {!esNuevo && tab !== 'historial' && tab !== 'datos' && (
            <button type="button" onClick={onClose} className="ps-btn ps-btn-secondary">
              <span className="ps-btn-secondary-text">Cancelar</span>
            </button>
          )}
          {!esNuevo && tab !== 'historial' && tab !== 'datos' && (
            <button type="button" onClick={handleGuardar} className="ps-btn ps-btn-primary">
              <span className="ps-btn-primary-text">Guardar cambios</span>
            </button>
          )}
          {esNuevo && (
            <button type="button" onClick={handleGuardar} className="ps-btn ps-btn-primary">
              <span className="ps-btn-primary-text">Crear empleado</span>
            </button>
          )}
        </div>

      </div>
    </div>
  );
}

// ─── Tarjeta de empleado (card view) ─────────────────────────────────────────
function EmpleadoCard({ emp, bloqueada, onPress, colors, horariosLocales }) {
  const rol    = { ...(ROLES[normalizarRol(emp.rol)] ?? { bg: '#F0F3F4', text: 'var(--color-texto-secundario)' }), label: etiquetaRol(emp.rol) };
  const turno  = emp.turno ? (TURNOS[emp.turno] ?? { label: emp.turno }) : null; // administrador no tiene turno
  const rangoTurno = obtenerRangoTurno(horariosLocales, emp.localAsignado, emp.turno, emp.rol);
  const enLinea = estaRealmenteEnLinea(emp);
  const locales  = localesDeEmpleado(emp);
  const localCol = locales[0] ? LOCAL_COLORS[locales[0]] : null;

  return (
    <button
      type="button"
      onClick={() => onPress(emp)}
      className="ps-emp-card ps-reset-btn"
      style={{
        backgroundColor: colors.surface, borderColor: colors.border,
        opacity: !emp.activo ? 0.6 : 1,
      }}
    >
      {/* Avatar + estado online */}
      <div style={{ position: 'relative', marginRight: 12 }}>
        <div className="ps-avatar" style={{ backgroundColor: rol.bg }}>
          <span className="ps-avatar-text" style={{ color: rol.text }}>{getInitials(nombreCompleto(emp))}</span>
        </div>
        <span className="ps-online-dot" style={{ backgroundColor: enLinea ? 'var(--color-exito)' : '#BDC3C7' }} />
      </div>

      {/* Info */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="ps-row" style={{ gap: 6, marginBottom: 3 }}>
          <p className="ps-emp-nombre" style={{ color: colors.textPrimary, flex: '0 1 auto' }}>{nombreCompleto(emp)}</p>
          <EtiquetasCuenta emp={emp} bloqueada={bloqueada} />
        </div>
        <p className="ps-emp-rut" style={{ color: colors.textSecondary, margin: 0 }}>{emp.rut}</p>
        <div className="ps-row" style={{ gap: 5, marginTop: 5, flexWrap: 'wrap' }}>
          {/* Rol */}
          <span className="ps-mini-chip ps-row" style={{ backgroundColor: rol.bg, gap: 3 }}>
            <RolIcon rol={emp.rol} size={10} color={rol.text} />
            <span className="ps-mini-chip-text" style={{ color: rol.text }}>{rol.label}</span>
          </span>
          {/* Local (solo cajero) */}
          {locales.length > 0 && localCol && (
            <span className="ps-mini-chip ps-row" style={{ backgroundColor: localCol.bg, gap: 3 }}>
              <LocalIcon loc={locales[0]} size={10} color={localCol.text} />
              <span className="ps-mini-chip-text" style={{ color: localCol.text }}>
                {LOCAL_LABELS[locales[0]]}{locales.length > 1 ? ` +${locales.length - 1}` : ''}
              </span>
            </span>
          )}
          {/* Turno (no aplica a administrador) */}
          {turno && (
            <span className="ps-mini-chip ps-row" style={{ backgroundColor: '#F0F3F4', gap: 3 }}>
              <TurnoIcon turno={emp.turno} size={10} color="var(--color-texto-secundario)" />
              <span className="ps-mini-chip-text" style={{ color: 'var(--color-texto-secundario)' }}>
                {turno.label}{rangoTurno ? ` · ${rangoTurno.hora_inicio}–${rangoTurno.hora_fin}` : ''}
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Hora ultimo inicio sesión */}
      <div className="ps-col" style={{ alignItems: 'flex-end', gap: 4 }}>
        {enLinea && (
          <div className="ps-row" style={{ gap: 3 }}>
            <FiCircle size={7} color="var(--color-exito)" />
            <span style={{ fontSize: 10, color: 'var(--color-exito)', fontWeight: 600 }}>En línea</span>
          </div>
        )}
        <span style={{ fontSize: 10, color: colors.textSecondary }}>
          {formatFechaHora(emp.ultimaConexion)}
        </span>
        {emp.restriccionHorario && (
          <div className="ps-row" style={{ gap: 3 }}>
            <FiLock size={10} color="var(--color-info)" />
            <span style={{ fontSize: 10, color: 'var(--color-info)' }}>horario</span>
          </div>
        )}
      </div>
    </button>
  );
}

// ─── Fila de tabla (table view) ───────────────────────────────────────────────
function EmpleadoFila({ emp, bloqueada, onPress, colors: colorsProp, isLast, horariosLocales }) {
  const { colors: colorsTheme } = useTheme();
  const colors  = colorsProp ?? colorsTheme;
  const rol     = { ...(ROLES[normalizarRol(emp.rol)] ?? { bg: '#F0F3F4', text: 'var(--color-texto-secundario)' }), label: etiquetaRol(emp.rol) };
  const turno   = emp.turno ? (TURNOS[emp.turno] ?? { label: emp.turno }) : null; // administrador no tiene turno
  const rangoTurno = obtenerRangoTurno(horariosLocales, emp.localAsignado, emp.turno, emp.rol);
  const enLinea = estaRealmenteEnLinea(emp);
  const locales  = localesDeEmpleado(emp);
  const localCol = locales[0] ? LOCAL_COLORS[locales[0]] : null;

  return (
    <button
      type="button"
      onClick={() => onPress(emp)}
      className="ps-table-row ps-reset-btn"
      style={{
        borderBottom: isLast ? 'none' : `0.5px solid ${colors.border}`,
        backgroundColor: !emp.activo ? 'var(--color-superficie-suave)' : 'transparent',
        opacity: !emp.activo ? 0.7 : 1,
      }}
    >
      {/* Nombre + RUT */}
      <div style={{ flex: 2, display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <div className="ps-avatar-sm" style={{ backgroundColor: rol.bg }}>
          <span className="ps-avatar-sm-text" style={{ color: rol.text }}>{getInitials(nombreCompleto(emp))}</span>
        </div>
        <div style={{ minWidth: 0 }}>
          <p style={{ fontSize: 12, fontWeight: 600, color: colors.textPrimary, margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{nombreCompleto(emp)}</p>
          <p style={{ fontSize: 10, color: colors.textSecondary, margin: 0 }}>{emp.rut}</p>
        </div>
      </div>

      {/* Rol */}
      <div style={{ flex: 1 }}>
        <span className="ps-mini-chip ps-row" style={{ backgroundColor: rol.bg, gap: 3 }}>
          <RolIcon rol={emp.rol} size={10} color={rol.text} />
          <span className="ps-mini-chip-text" style={{ color: rol.text }}>{rol.label}</span>
        </span>
      </div>

      {/* Local */}
      <div style={{ flex: 1 }}>
        {locales.length > 0 && localCol ? (
          <div className="ps-col" style={{ gap: 2, alignItems: 'flex-start' }}>
            {locales.slice(0, 2).map(loc => {
              const lc = LOCAL_COLORS[loc];
              return (
                <span key={loc} className="ps-mini-chip ps-row" style={{ backgroundColor: lc?.bg, gap: 3 }}>
                  <LocalIcon loc={loc} size={10} color={lc?.text} />
                  <span className="ps-mini-chip-text" style={{ color: lc?.text }}>{LOCAL_LABELS[loc]}</span>
                </span>
              );
            })}
            {locales.length > 2 && (
              <span style={{ fontSize: 10, color: colors.textSecondary }}>+{locales.length - 2} más</span>
            )}
          </div>
        ) : (
          <span style={{ fontSize: 11, color: colors.textSecondary }}>Sin local</span>
        )}
      </div>

      {/* Turno (no aplica a administrador) */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        {turno ? (
          <>
            <TurnoIcon turno={emp.turno} size={11} color={colors.textSecondary} />
            <div>
              <p style={{ fontSize: 11, color: colors.textSecondary, margin: 0 }}>{turno.label}</p>
              <p style={{ fontSize: 10, color: colors.textSecondary, margin: 0 }}>
                {rangoTurno ? `${rangoTurno.hora_inicio}–${rangoTurno.hora_fin}` : '—'}
              </p>
            </div>
          </>
        ) : (
          <span style={{ fontSize: 11, color: colors.textSecondary }}>Sin turno</span>
        )}
      </div>

      {/* Hora ultimo inicio sesión */}
      <div style={{ flex: 1.2, display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
        <div className="ps-row" style={{ gap: 4 }}>
          <span style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: enLinea ? 'var(--color-exito)' : '#BDC3C7', marginTop: 1 }} />
          <span style={{ fontSize: 10, color: colors.textSecondary }}>{formatFechaHora(emp.ultimaConexion)}</span>
        </div>
        <div className="ps-row" style={{ gap: 4, marginTop: 3 }}>
          <EtiquetasCuenta emp={emp} bloqueada={bloqueada} />
        </div>
      </div>
    </button>
  );
}

// ─── Fila compacta para tabla mobile ─────────────────────────────────────────
function EmpleadoFilaMobile({ emp, bloqueada, onPress, colors, isLast, horariosLocales }) {
  const rol    = { ...(ROLES[normalizarRol(emp.rol)] ?? { bg: '#F0F3F4', text: 'var(--color-texto-secundario)' }), label: etiquetaRol(emp.rol) };
  const turno  = emp.turno ? (TURNOS[emp.turno] ?? { label: emp.turno }) : null; // administrador no tiene turno
  const rangoTurno = obtenerRangoTurno(horariosLocales, emp.localAsignado, emp.turno, emp.rol);
  const enLinea = estaRealmenteEnLinea(emp);

  return (
    <button
      type="button"
      onClick={() => onPress(emp)}
      className="ps-table-row ps-reset-btn"
      style={{
        borderBottom: isLast ? 'none' : `0.5px solid ${colors.border}`,
        backgroundColor: !emp.activo ? 'var(--color-superficie-suave)' : 'transparent',
        opacity: !emp.activo ? 0.7 : 1,
      }}
    >
      {/* Empleado */}
      <div style={{ flex: 2, display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <div style={{ position: 'relative' }}>
          <div className="ps-avatar-sm" style={{ backgroundColor: rol.bg }}>
            <span className="ps-avatar-sm-text" style={{ color: rol.text }}>{getInitials(nombreCompleto(emp))}</span>
          </div>
          <span style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: enLinea ? 'var(--color-exito)' : '#BDC3C7', position: 'absolute', bottom: 0, right: 0, border: '1px solid #FFFFFF' }} />
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <p style={{ fontSize: 12, fontWeight: 600, color: colors.textPrimary, margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{nombreCompleto(emp)}</p>
          <p style={{ fontSize: 10, color: colors.textSecondary, margin: 0 }}>{emp.rut}</p>
          <div className="ps-row" style={{ gap: 4, flexWrap: 'wrap' }}>
            <EtiquetasCuenta emp={emp} bloqueada={bloqueada} />
          </div>
        </div>
      </div>

      {/* Rol */}
      <div style={{ flex: 1, display: 'flex', justifyContent: 'center' }}>
        <span className="ps-mini-chip ps-row" style={{ backgroundColor: rol.bg, gap: 3 }}>
          <RolIcon rol={emp.rol} size={9} color={rol.text} />
          <span className="ps-mini-chip-text" style={{ color: rol.text }}>{rol.label}</span>
        </span>
      </div>

      {/* Turno (no aplica a administrador) */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 3 }}>
        {turno ? (
          <>
            <TurnoIcon turno={emp.turno} size={10} color={colors.textSecondary} />
            <span style={{ fontSize: 10, color: colors.textSecondary }}>
              {turno.label}{rangoTurno ? ` · ${rangoTurno.hora_inicio}–${rangoTurno.hora_fin}` : ''}
            </span>
          </>
        ) : (
          <span style={{ fontSize: 10, color: colors.textSecondary }}>Sin turno</span>
        )}
      </div>
    </button>
  );
}

// ─── Métricas KPI ─────────────────────────────────────────────────────────────
function MetricasPersonal({ usuarios, colors, esAdmin }) {
  const usuariosActivos = usuarios.filter(usuarioActivo);
  const total      = esAdmin ? usuarios.length : usuariosActivos.length;
  const activos    = usuariosActivos.length;
  const enLinea    = usuariosActivos.filter(estaRealmenteEnLinea).length;
  const cajeros    = usuariosActivos.filter(e => normalizarRol(e.rol) === 'cajero').length;
  const repartidores = usuariosActivos.filter(e => normalizarRol(e.rol) === 'delivery').length;
  const supervisores = usuariosActivos.filter(e => normalizarRol(e.rol) === 'supervisor').length;

  const metricas = [
    { label: 'Total',        value: total,   color: colors.textPrimary },
    { label: 'Activos',      value: activos, color: 'var(--color-exito)' },
    { label: 'En línea',     value: enLinea, color: enLinea > 0 ? 'var(--color-info)' : colors.textPrimary },
    { label: 'Cajeros',      value: cajeros, color: colors.textPrimary },
    { label: 'Repartidores', value: repartidores, color: colors.textPrimary },
    ...(esAdmin ? [{ label: 'Supervisores', value: supervisores, color: 'var(--color-aviso)' }] : []),
  ];

  return (
    <div data-tour="usr-kpis" className="ps-row" style={{ gap: 8, flexWrap: 'wrap' }}>
      {metricas.map((m, i) => (
        <div key={i} className="ps-kpi-card" style={{ backgroundColor: colors.surface, borderColor: colors.border }}>
          <p className="ps-kpi-label" style={{ color: colors.textSecondary, margin: 0 }}>{m.label}</p>
          <p className="ps-kpi-value" style={{ color: m.color, margin: 0 }}>{m.value}</p>
        </div>
      ))}
    </div>
  );
}

// Tour de la ventana "Usuarios" (HU-50). Los pasos cuyo elemento no exista en la
// versión de escritorio o móvil activa se omiten automáticamente.
const PASOS_TOUR_USUARIOS = [
  { target: '[data-tour="usr-kpis"]', content: 'Resumen de tu equipo: total de usuarios, activos, en línea ahora, cajeros, repartidores y supervisores.' },
  { target: '[data-tour="usr-vista"]', content: 'Cambia entre la vista de tabla y la vista de tarjetas.' },
  { target: '[data-tour="usr-filtros"]', content: 'Busca a una persona por nombre o RUT y filtra la lista por rol (Cajero, Cocinero, Delivery, Supervisor) y por local. El Administrador también puede filtrar las cuentas activas, desactivadas y bloqueadas.' },
  { target: '[data-tour="usr-lista"]', content: 'Lista de tu equipo con el rol y el turno de cada persona. Presiona a un empleado para abrir su ficha: datos, locales asignados, actividad y cambios rápidos.' },
];

// Estado de la cuenta. Solo el Administrador ve las desactivadas y las bloqueadas, porque es quien puede cambiarlas.
const ESTADOS_CUENTA = [
  { id: null,          label: 'Todos los estados' },
  { id: 'activa',      label: 'Activas' },
  { id: 'desactivada', label: 'Desactivadas' },
  { id: 'bloqueada',   label: 'Bloqueadas' },
];

function cumpleEstado(emp, estado, bloqueados, esAdmin) {
  if (!esAdmin || estado === 'activa') return usuarioActivo(emp);
  if (estado === 'desactivada') return !usuarioActivo(emp);
  if (estado === 'bloqueada')   return bloqueados.has(normalizarCorreo(emp.email));
  return true;
}

// ─── Barra de filtros ─────────────────────────────────────────────────────────
function FiltroBar({ filtros, setFiltros, colors, esAdmin }) {
  return (
    <div data-tour="usr-filtros" className="ps-row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>

      {/* Búsqueda */}
      <div className="ps-search-box" style={{ borderColor: colors.border, backgroundColor: colors.surface, flex: 1, minWidth: 160 }}>
        <FiSearch size={13} color={colors.textSecondary} />
        <input
          className="ps-search-input"
          style={{ color: colors.textPrimary }}
          placeholder="Buscar nombre o RUT..."
          value={filtros.busqueda}
          onChange={e => setFiltros(p => ({ ...p, busqueda: e.target.value }))}
        />
      </div>

      {/* Rol */}

      {[{ id: null, label: 'Todos' }, { id: 'cajero', label: 'Cajero' }, { id: 'cocinero', label: 'Cocinero' }, { id: 'delivery', label: 'Delivery' }, ...(esAdmin ? [{ id: 'supervisor', label: 'Supervisor' }] : [])].map(r => (
        <button key={String(r.id)} type="button" onClick={() => setFiltros(p => ({ ...p, rol: r.id }))}
          className="ps-filter-chip"
          style={{
            borderColor: filtros.rol === r.id ? 'var(--color-texto-titulo)' : colors.border,
            backgroundColor: filtros.rol === r.id ? 'var(--color-texto-titulo)' : 'transparent',
          }}>
          {r.id && <RolIcon rol={r.id} size={10} color={filtros.rol === r.id ? '#FFFFFF' : colors.textSecondary} />}
          <span className="ps-filter-chip-text" style={{ color: filtros.rol === r.id ? '#FFFFFF' : colors.textSecondary }}>{r.label}</span>
        </button>
      ))}

      {/* Local */}
      {[{ id: null, label: 'Todos los locales' }, ...LOCALES_LIST.map(l => ({ id: l, label: LOCAL_LABELS[l] }))].map(l => (
        <button key={String(l.id)} type="button" onClick={() => setFiltros(p => ({ ...p, local: l.id }))}
          className="ps-filter-chip"
          style={{
            borderColor: filtros.local === l.id ? 'var(--color-texto-titulo)' : colors.border,
            backgroundColor: filtros.local === l.id ? 'var(--color-texto-titulo)' : 'transparent',
          }}>
          {l.id && <LocalIcon loc={l.id} size={10} color={filtros.local === l.id ? '#FFFFFF' : colors.textSecondary} />}
          <span className="ps-filter-chip-text" style={{ color: filtros.local === l.id ? '#FFFFFF' : colors.textSecondary }}>{l.label}</span>
        </button>
      ))}

      {/* Estado de la cuenta */}
      {esAdmin && ESTADOS_CUENTA.map(s => (
        <button key={String(s.id)} type="button" onClick={() => setFiltros(p => ({ ...p, estado: s.id }))}
          className="ps-filter-chip"
          style={{
            borderColor: filtros.estado === s.id ? 'var(--color-texto-titulo)' : colors.border,
            backgroundColor: filtros.estado === s.id ? 'var(--color-texto-titulo)' : 'transparent',
          }}>
          <span className="ps-filter-chip-text" style={{ color: filtros.estado === s.id ? '#FFFFFF' : colors.textSecondary }}>{s.label}</span>
        </button>
      ))}

    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// LAYOUT DESKTOP
// ─────────────────────────────────────────────────────────────────────────────
function DesktopLayout({ usuarios, bloqueados, onGuardar, onDesactivar, onClose, esAdmin, verificarDuplicados, horariosLocales }) {
  const { colors } = useTheme();
  const [vista,    setVista]    = useState('tabla'); // 'tabla' | 'cards'
  const [filtros,  setFiltros]  = useState({ busqueda: '', rol: null, local: null, estado: null });
  const [modalEmpId, setModalEmpId] = useState(null);
  const modalEmp = modalEmpId === 'nuevo' ? null : usuarios.find(e => e.id === modalEmpId) ?? null;

  const empFiltrados = useMemo(() => usuarios.filter(e => {
    // Nadie ve empleados con rol "administrador" en esta lista, ni siquiera otro "administrador".
    if (normalizarRol(e.rol) === 'administrador') return false;
    // Solo el administrador puede ver empleados con rol "supervisor".
    // Un "supervisor" que mira la lista no ve a otros supervisores.
    if (!esAdmin && normalizarRol(e.rol) === 'supervisor') return false;
    if (!cumpleEstado(e, filtros.estado, bloqueados, esAdmin)) return false;
    if (filtros.rol   && normalizarRol(e.rol) !== filtros.rol)   return false;
    if (filtros.local && !localesAsignados(e.localAsignado).includes(filtros.local)) return false;
    if (filtros.busqueda) {
      const q = filtros.busqueda.toLowerCase();
      if (!nombreCompleto(e).toLowerCase().includes(q) && !e.rut.includes(q)) return false;
    }
    return true;
  }), [usuarios, filtros, esAdmin, bloqueados]);

  return (
    <div className="psd-screen" style={{ backgroundColor: colors.bg }}>

      {/* ── Main ── */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>

        {/* Topbar */}
        <div className="psd-topbar" style={{ backgroundColor: colors.surface, borderBottomColor: colors.border }}>
          <div className="ps-row" style={{ gap: 8 }}>
            <FaUsers size={18} color={colors.textPrimary} />
            <div>
              <p className="psd-topbar-title" style={{ color: colors.textPrimary }}>Usuarios</p>
              <p className="psd-topbar-sub" style={{ color: colors.textSecondary }}>
                {usuarios.filter(usuarioActivo).length} usuarios activos · {usuarios.filter(e => usuarioActivo(e) && estaRealmenteEnLinea(e)).length} en línea ahora
              </p>
            </div>
          </div>

          <div className="ps-row" style={{ gap: 10 }}>
            <TourGuiado variante="encabezado" zIndex={3000} steps={PASOS_TOUR_USUARIOS} />
            {/* Botón cerrar */}
            <button type="button" className="ps-reset-btn" onClick={onClose}>
              <FiX size={20} color="var(--color-texto-secundario)" />
            </button>
          </div>
        </div>

        <div className="ps-scroll" style={{ flex: 1, padding: 16, paddingBottom: 40 }}>

          {/* KPIs */}
          <SolicitudesTiempoExtra usuarios={usuarios} />
          <MetricasPersonal usuarios={usuarios} colors={colors} esAdmin={esAdmin} />

          {/* Filtros + toggle vista */}
          <div className="ps-row" style={{ justifyContent: 'space-between', marginTop: 16, marginBottom: 4 }}>
            <p className="ps-section-label" style={{ color: colors.textSecondary, margin: 0 }}>USUARIOS · {empFiltrados.length}</p>
            <div data-tour="usr-vista" className="ps-row" style={{ gap: 4 }}>
              {[{ id: 'tabla', Icon: FiList }, { id: 'cards', Icon: FiGrid }].map(v => (
                <button key={v.id} type="button" onClick={() => setVista(v.id)}
                  className="ps-vista-btn"
                  style={vista === v.id ? { backgroundColor: 'var(--color-texto-titulo)' } : {}}>
                  <v.Icon size={14} color={vista === v.id ? '#FFFFFF' : colors.textSecondary} />
                </button>
              ))}
            </div>
          </div>

          <FiltroBar filtros={filtros} setFiltros={setFiltros} colors={colors} esAdmin={esAdmin} />

          {/* Vista tabla */}
          {vista === 'tabla' && (
            <div data-tour="usr-lista" className="ps-table-wrap" style={{ borderColor: colors.border, backgroundColor: colors.surface }}>
              {/* Header tabla */}
              <div className="ps-table-header" style={{ borderBottomColor: colors.border, backgroundColor: colors.bg }}>
                {['Empleado', 'Rol', 'Local', 'Turno', 'Hora ultimo inicio sesión'].map(h => (
                  <span key={h} className="ps-table-header-text" style={{ color: colors.textSecondary, flex: h === 'Empleado' ? 2 : h === 'Hora ultimo inicio sesión' ? 1.2 : 1 }}>{h}</span>
                ))}
              </div>
              {empFiltrados.length === 0 ? (
                <div className="ps-empty-box" style={{ border: 'none', margin: 16 }}>
                  <FiUser size={22} color="#BDC3C7" style={{ marginBottom: 6 }} />
                  <p className="ps-empty-text" style={{ color: colors.textSecondary }}>No hay usuarios con esos filtros</p>
                </div>
              ) : empFiltrados.map((emp, i) => (
                <EmpleadoFila key={emp.id} emp={emp} bloqueada={bloqueados.has(normalizarCorreo(emp.email))} colors={colors} horariosLocales={horariosLocales}
                  onPress={e => setModalEmpId(e.id)} isLast={i === empFiltrados.length - 1} />
              ))}
            </div>
          )}

          {/* Vista cards */}
          {vista === 'cards' && (
            <div data-tour="usr-lista" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {empFiltrados.length === 0 ? (
                <div className="ps-empty-box" style={{ backgroundColor: colors.surface, borderColor: colors.border }}>
                  <FiUser size={22} color="#BDC3C7" style={{ marginBottom: 6 }} />
                  <p className="ps-empty-text" style={{ color: colors.textSecondary }}>No hay usuarios con esos filtros</p>
                </div>
              ) : empFiltrados.map(emp => (
                <EmpleadoCard key={emp.id} emp={emp} bloqueada={bloqueados.has(normalizarCorreo(emp.email))} colors={colors} horariosLocales={horariosLocales} onPress={e => setModalEmpId(e.id)} />
              ))}
            </div>
          )}

        </div>
      </div>

      {/* Modal empleado */}
      {!!modalEmpId && (
        <ModalEmpleado
          visible={!!modalEmpId}
          empleado={modalEmp}
          esNuevo={modalEmpId === 'nuevo'}
          esAdmin={esAdmin}
          onClose={() => setModalEmpId(null)}
          onGuardar={onGuardar}
          onDesactivar={onDesactivar}
          verificarDuplicados={verificarDuplicados}
          horariosLocales={horariosLocales}
        />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// LAYOUT MOBILE
// ─────────────────────────────────────────────────────────────────────────────
function MobileLayout({ usuarios, bloqueados, onGuardar, onDesactivar, onClose, esAdmin, verificarDuplicados, horariosLocales }) {
  const { colors } = useTheme();
  const [filtros,  setFiltros]  = useState({ busqueda: '', rol: null, local: null, estado: null });
  const [modalEmpId, setModalEmpId] = useState(null);
  const modalEmp = modalEmpId === 'nuevo' ? null : usuarios.find(e => e.id === modalEmpId) ?? null;
  const [vista,    setVista]    = useState('cards'); // 'cards' | 'tabla'

  const empFiltrados = useMemo(() => usuarios.filter(e => {
    // Nadie ve empleados con rol "administrador" en esta lista, ni siquiera otro "administrador".
    if (normalizarRol(e.rol) === 'administrador') return false;
    // Solo el administrador puede ver empleados con rol "supervisor".
    // Un "supervisor" que mira la lista no ve a otros supervisores.
    if (!esAdmin && normalizarRol(e.rol) === 'supervisor') return false;
    if (!cumpleEstado(e, filtros.estado, bloqueados, esAdmin)) return false;
    if (filtros.rol   && normalizarRol(e.rol) !== filtros.rol)   return false;
    if (filtros.local && !localesAsignados(e.localAsignado).includes(filtros.local)) return false;
    if (filtros.busqueda) {
      const q = filtros.busqueda.toLowerCase();
      if (!nombreCompleto(e).toLowerCase().includes(q) && !e.rut.includes(q)) return false;
    }
    return true;
  }), [usuarios, filtros, esAdmin, bloqueados]);

  return (
    <div className="ps-screen" style={{ backgroundColor: colors.bg }}>

      {/* Header */}
      <div className="ps-header" style={{ backgroundColor: colors.surface, borderBottomColor: colors.border }}>
        <div className="ps-row" style={{ gap: 8 }}>
          <FaUsers size={16} color={colors.textPrimary} />
          <div>
            <p className="ps-header-title" style={{ color: colors.textPrimary, margin: 0 }}>Usuarios</p>
            <p className="ps-header-sub" style={{ color: colors.textSecondary, margin: 0 }}>
              {usuarios.filter(usuarioActivo).length} activos · {usuarios.filter(e => usuarioActivo(e) && estaRealmenteEnLinea(e)).length} en línea
            </p>
          </div>
        </div>
        <div className="ps-row" style={{ gap: 10 }}>
          <TourGuiado variante="encabezado" zIndex={3000} steps={PASOS_TOUR_USUARIOS} />
          <button type="button" className="ps-reset-btn" onClick={onClose}>
            <FiX size={20} color="var(--color-texto-secundario)" />
          </button>
        </div>
      </div>

      <div className="ps-scroll" style={{ flex: 1, padding: 12, paddingBottom: 40 }}>

        {/* KPIs */}
        <SolicitudesTiempoExtra usuarios={usuarios} />
        <MetricasPersonal usuarios={usuarios} colors={colors} esAdmin={esAdmin} />

        <div style={{ marginTop: 14, marginBottom: 6 }}>
          <FiltroBar filtros={filtros} setFiltros={setFiltros} colors={colors} esAdmin={esAdmin} />
        </div>

        {/* Section label + vista toggle */}
        <div className="ps-row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <p className="ps-section-label" style={{ color: colors.textSecondary, margin: 0 }}>
            USUARIOS · {empFiltrados.length}
          </p>
          <div data-tour="usr-vista" className="ps-row" style={{ gap: 4 }}>
            {[{ id: 'cards', Icon: FiGrid }, { id: 'tabla', Icon: FiList }].map(v => (
              <button key={v.id} type="button" onClick={() => setVista(v.id)}
                className="ps-vista-btn"
                style={vista === v.id ? { backgroundColor: 'var(--color-texto-titulo)' } : {}}>
                <v.Icon size={14} color={vista === v.id ? '#FFFFFF' : colors.textSecondary} />
              </button>
            ))}
          </div>
        </div>

        {/* Vista cards */}
        {vista === 'cards' && (
          empFiltrados.length === 0 ? (
            <div className="ps-empty-box" style={{ backgroundColor: colors.surface, borderColor: colors.border }}>
              <FiUser size={22} color="#BDC3C7" style={{ marginBottom: 6 }} />
              <p className="ps-empty-text" style={{ color: colors.textSecondary }}>No hay usuarios con esos filtros</p>
            </div>
          ) : empFiltrados.map(emp => (
            <EmpleadoCard key={emp.id} emp={emp} bloqueada={bloqueados.has(normalizarCorreo(emp.email))} colors={colors} horariosLocales={horariosLocales} onPress={e => setModalEmpId(e.id)} />
          ))
        )}

        {/* Vista tabla */}
        {vista === 'tabla' && (
          <div data-tour="usr-lista" className="ps-table-wrap" style={{ borderColor: colors.border, backgroundColor: colors.surface }}>
            <div className="ps-table-header" style={{ borderBottomColor: colors.border, backgroundColor: colors.bg }}>
              {['Empleado', 'Rol', 'Turno'].map(h => (
                <span key={h} className="ps-table-header-text" style={{ color: colors.textSecondary, flex: h === 'Empleado' ? 2 : 1 }}>{h}</span>
              ))}
            </div>
            {empFiltrados.length === 0 ? (
              <div className="ps-empty-box" style={{ border: 'none', margin: 16 }}>
                <FiUser size={22} color="#BDC3C7" style={{ marginBottom: 6 }} />
                <p className="ps-empty-text" style={{ color: colors.textSecondary }}>No hay usuarios con esos filtros</p>
              </div>
            ) : empFiltrados.map((emp, i) => (
              <EmpleadoFilaMobile key={emp.id} emp={emp} bloqueada={bloqueados.has(normalizarCorreo(emp.email))} colors={colors} horariosLocales={horariosLocales}
                onPress={e => setModalEmpId(e.id)} isLast={i === empFiltrados.length - 1} />
            ))}
          </div>
        )}

      </div>

      {!!modalEmpId && (
        <ModalEmpleado
          visible={!!modalEmpId}
          empleado={modalEmp}
          esNuevo={modalEmpId === 'nuevo'}
          esAdmin={esAdmin}
          onClose={() => setModalEmpId(null)}
          onGuardar={onGuardar}
          onDesactivar={onDesactivar}
          verificarDuplicados={verificarDuplicados}
          horariosLocales={horariosLocales}
        />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// PANTALLA PRINCIPAL
// ─────────────────────────────────────────────────────────────────────────────
export default function PersonalModal({ visible, onClose }) {
  const width      = useWindowWidth();
  const isDesktop  = width >= DESKTOP_BREAKPOINT;

  const [usuarios, setPersonal] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [horariosLocales, setHorariosLocales] = useState({});

  const { usuario } = useAuth();
  const esAdmin = esAdministrador(usuario?.rol);

  const bloqueados = useCorreosBloqueados(usuarios, visible && esAdmin);

  // "En línea" depende de la hora: si alguien cierra el navegador no llega ningún cambio desde
  // Firebase, así que la pantalla se vuelve a calcular cada 30 s.
  const [, recalcularPresencia] = useState(0);
  useEffect(() => {
    if (!visible) return undefined;
    const intervalo = setInterval(() => recalcularPresencia((n) => n + 1), 30 * 1000);
    return () => clearInterval(intervalo);
  }, [visible]);

  // Suscripción en tiempo real al usuarios
  useEffect(() => {
    if (!visible) return;
    setCargando(true);
    setError(null);
    const cancelar = suscribirPersonal((empleados) => {
      // Excluir al usuario que inició sesión de la lista
      const sinMiUsuario = empleados.filter(e => e.id !== usuario?.id && e.email !== usuario?.email);
      setPersonal(sinMiUsuario);
      setCargando(false);
    });
    return () => cancelar();
  }, [visible, usuario?.id, usuario?.email]);

  // Carga los horarios (turnoDia/turnoNoche) de los 3 locales una sola vez al
  // abrir el modal. Se cargan los horarios de los tres locales y Delivery.
  // reparten como prop hacia las tarjetas/tablas/formulario — así ninguno de
  // esos componentes necesita hacer su propio fetch.
  useEffect(() => {
    if (!visible) return;
    let activo = true;
    const localesConHorario = [...LOCALES_LIST, 'delivery'];
    Promise.all(localesConHorario.map((loc) => obtenerHorarioLocal(loc)))
      .then((modelos) => {
        if (!activo) return;
        const mapa = {};
        localesConHorario.forEach((loc, i) => { mapa[loc] = modelos[i]; });
        setHorariosLocales(mapa);
      })
      .catch((err) => console.error('Error al cargar horarios de locales:', err));
    return () => { activo = false; };
  }, [visible]);

  const verificarDuplicados = useCallback(async (rut, email) => {
    return verificarDuplicadosEmpleado(rut, email);
  }, []);

  const handleGuardar = useCallback(async (emp, passwordTemporal) => {
    try {
      // Respaldo de la jerarquía de roles: el administrador no se asigna a nadie y el supervisor
      // no asigna supervisores. Solo se valida si el rol es nuevo o cambió.
      const rolAnterior = emp.id ? normalizarRol(usuarios.find((u) => u.id === emp.id)?.rol) : null;
      if (normalizarRol(emp.rol) !== rolAnterior && !puedeAsignarRol(usuario?.rol, emp.rol)) {
        setError('No tienes permisos para asignar el rol seleccionado.');
        return false;
      }
      // El estado anterior se lee ANTES de guardar (la lista se actualiza sola al guardar).
      const antes = emp.id ? usuarios.find((u) => u.id === emp.id) : null;
      let uidNuevo = null;
      if (!emp.id) {
        const creado = await crearEmpleado(emp, passwordTemporal, usuario?.rol);
        uidNuevo = typeof creado === 'string' ? creado : (creado?.id ?? creado?.uid ?? null);
      } else {
        await actualizarEmpleado(emp.id, emp, usuario?.rol, CAMPOS_EDITABLES_PERSONAL);
      }
      // El historial nunca debe impedir que el guardado se considere exitoso.
      try {
        if (emp.id) {
          await registrarCambiosDeCuenta({ uid: emp.id, antes, despues: emp, realizadoPor: usuario });
        } else if (uidNuevo) {
          await registrarAltaDeCuenta({ uid: uidNuevo, cuenta: emp, realizadoPor: usuario });
        }
      } catch (errHistorial) {
        console.error('No se pudo registrar el historial de cambios:', errHistorial);
      }
      return true;
    } catch (err) {
      console.error('Error al guardar empleado:', err);
      setError(err?.message === 'ROL_NO_PERMITIDO'
        ? 'No tienes permisos para asignar el rol seleccionado.'
        : 'No se pudo guardar el empleado. Intenta de nuevo.');
      return false;
    }
  }, [usuarios, usuario]);

  const handleDesactivar = useCallback(async (id) => {
    try {
      const emp = usuarios.find(e => e.id === id);
      if (!emp) return false;
      await toggleActivoEmpleado(id, !emp.activo);
      try {
        await registrarCambiosDeCuenta({
          uid: id, antes: emp, despues: { activo: !emp.activo }, realizadoPor: usuario, tipo: 'estado',
        });
      } catch (errHistorial) {
        console.error('No se pudo registrar el historial de cambios:', errHistorial);
      }
      return true;
    } catch (err) {
      console.error('Error al cambiar estado:', err);
      setError('No se pudo cambiar el estado. Intenta de nuevo.');
      return false;
    }
  }, [usuarios, usuario]);

  if (!visible) return null;

  return (
    <div className="ps-overlay" onClick={onClose}>
      <div
        className="ps-overlay-inner"
        style={{
          marginTop: isDesktop ? 40 : 0,
          marginLeft: isDesktop ? 40 : 0,
          marginRight: isDesktop ? 40 : 0,
          marginBottom: isDesktop ? 40 : 0,
          borderTopLeftRadius: isDesktop ? 20 : 0,
          borderTopRightRadius: isDesktop ? 20 : 0,
          width: isDesktop ? 'calc(100% - 80px)' : '100%',
        }}
        onClick={e => e.stopPropagation()}
      >
        {cargando ? (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' }}>
            <Spinner size={32} color="var(--color-texto-titulo)" />
            <span style={{ marginTop: 12, color: 'var(--color-texto-secundario)', fontSize: 13 }}>Cargando personal…</span>
          </div>
        ) : error ? (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', padding: 24 }}>
            <FiAlertTriangle size={28} color="var(--color-peligro)" style={{ marginBottom: 10 }} />
            <p style={{ fontSize: 15, fontWeight: 600, color: 'var(--color-texto-titulo)', marginBottom: 6 }}>Ocurrió un error</p>
            <p style={{ fontSize: 13, color: 'var(--color-texto-secundario)', textAlign: 'center', marginBottom: 20 }}>{error}</p>
            <button type="button" onClick={onClose} className="ps-btn ps-btn-secondary" style={{ flex: 'none', paddingLeft: 24, paddingRight: 24 }}>
              <span className="ps-btn-secondary-text">Cerrar</span>
            </button>
          </div>
        ) : isDesktop
          ? <DesktopLayout usuarios={usuarios} bloqueados={bloqueados} onGuardar={handleGuardar} onDesactivar={handleDesactivar} onClose={onClose} esAdmin={esAdmin} verificarDuplicados={verificarDuplicados} horariosLocales={horariosLocales} />
          : <MobileLayout  usuarios={usuarios} bloqueados={bloqueados} onGuardar={handleGuardar} onDesactivar={handleDesactivar} onClose={onClose} esAdmin={esAdmin} verificarDuplicados={verificarDuplicados} horariosLocales={horariosLocales} />
        }
      </div>
    </div>
  );
}