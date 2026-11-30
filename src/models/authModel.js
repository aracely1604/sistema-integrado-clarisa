import { signOut } from 'firebase/auth';
import { auth } from '../firebase';



// ─── Locales ──────────────────────────────────────────────────────────────────
export const LOCALES_LIST = ['comidaRapida', 'almacen', 'cafeteria'];

export const LOCAL_LABELS = { comidaRapida: 'ComidaRápida', almacen: 'Almacén', cafeteria: 'Cafetería' };

export const LOCAL_COLORS = {
  comidaRapida: { bg: '#E6F1FB', text: '#0C447C' },
  almacen:      { bg: '#EAF3DE', text: '#27500A' },
  cafeteria:    { bg: '#FAEEDA', text: '#633806' },
};

// ─── Roles ────────────────────────────────────────────────────────────────────
// unSoloLocal: true  → se elige exactamente un local
//              false → puede tener varios (o ninguno)
// tieneTurno:  false → turno = null (login sin restricción de turno)
export const ROLES = {
  admin:      { label: 'Administrador', bg: '#EEEDFE', text: '#3C3489', unSoloLocal: false, tieneTurno: false },
  supervisor: { label: 'Supervisor',    bg: '#EAF3DE', text: '#27500A', unSoloLocal: false, tieneTurno: false },
  cajero:     { label: 'Cajero',        bg: '#E6F1FB', text: '#0C447C', unSoloLocal: true,  tieneTurno: true  },
  cocinero:   { label: 'Cocinero',      bg: '#FCE8E6', text: '#9C2C20', unSoloLocal: true,  tieneTurno: true  },
  delivery:   { label: 'Delivery',      bg: '#FAEEDA', text: '#633806', unSoloLocal: true,  tieneTurno: true  },
};

// Jerarquía actual:
//   admin      (se muestra como "Administrador") → asigna todos los roles, EXCEPTO administrador.
//   supervisor (antes llamado "administrador")   → asigna todos, excepto supervisor y administrador.
// El rol administrador no se puede asignar a nadie desde Solicitudes ni desde Personal.
export const ROL_ADMIN = 'admin';
export const ROL_SUPERVISOR = 'supervisor';

/**
 * Devuelve la clave canónica del rol (la que se usa como clave de ROLES).
 * "administrador" y "admin" son el mismo rol: el administrador.
 * ATENCIÓN: antes 'administrador' se convertía en 'supervisor' (nombre antiguo). Las cuentas
 * antiguas que tengan guardado rol: 'administrador' con el significado viejo deben migrarse
 * a 'supervisor' en Firestore.
 */
export function normalizarRol(rol) {
  const clave = String(rol ?? '').trim().toLowerCase();
  return clave === 'administrador' ? ROL_ADMIN : clave;
}

export const esAdministrador = (rol) => normalizarRol(rol) === ROL_ADMIN;
export const esSupervisor = (rol) => normalizarRol(rol) === ROL_SUPERVISOR;
/** Administrador y supervisor gestionan cuentas (solicitudes y personal). */
export const puedeGestionarCuentas = (rol) => esAdministrador(rol) || esSupervisor(rol);

/** Nombre del rol para mostrar en pantalla (siempre con la nomenclatura actual). */
export function etiquetaRol(rol) {
  const clave = normalizarRol(rol);
  return ROLES[clave]?.label || (clave ? clave.charAt(0).toUpperCase() + clave.slice(1) : 'Sin rol');
}

/** ¿Quien tiene `rolQuienAsigna` puede asignar `rolAAsignar` a otra cuenta? */
export function puedeAsignarRol(rolQuienAsigna, rolAAsignar) {
  const quien = normalizarRol(rolQuienAsigna);
  const aAsignar = normalizarRol(rolAAsignar);
  if (!ROLES[aAsignar]) return false;
  if (aAsignar === ROL_ADMIN) return false; // el rol administrador no se asigna a nadie
  if (quien === ROL_ADMIN) return true;
  if (quien === ROL_SUPERVISOR) return aAsignar !== ROL_SUPERVISOR;
  return false;
}

/** Claves de ROLES que `rolQuienAsigna` puede asignar. */
export const rolesAsignables = (rolQuienAsigna) =>
  Object.keys(ROLES).filter((clave) => puedeAsignarRol(rolQuienAsigna, clave));

export function rolUsaUnSoloLocal(rol) {
  return ROLES[normalizarRol(rol)]?.unSoloLocal ?? true;
}

export function rolTieneTurno(rol) {
  return ROLES[normalizarRol(rol)]?.tieneTurno ?? true;
}

// ─── Turnos ───────────────────────────────────────────────────────────────────
export const TURNOS = {
  dia:   { label: 'Diurno' },
  noche: { label: 'Nocturno' },
};

// ─── Helpers de localAsignado ─────────────────────────────────────────────────
/** { cafeteria: true, almacen: false } → ['cafeteria'] */
export function localesAsignados(localAsignado) {
  if (typeof localAsignado === 'string') {
    const local = normalizarLocal(localAsignado);
    return local ? [local] : [];
  }
  if (!localAsignado || typeof localAsignado !== 'object') return [];
  return Object.entries(localAsignado)
    .filter(([, asignado]) => asignado === true)
    .map(([nombre]) => normalizarLocal(nombre))
    .filter(Boolean);
}

/** ['cafeteria'] → { comidaRapida: false, almacen: false, cafeteria: true } */
export function construirLocalAsignado(localesSeleccionados) {
  const obj = {};
  LOCALES_LIST.forEach((loc) => { obj[loc] = localesSeleccionados.includes(loc); });
  return obj;
}

/** Convierte valores antiguos ('comida_rapida', 'Almacén', ...) al nombre canónico. */
export function normalizarLocal(valor) {
  const clave = String(valor || '').trim().toLowerCase().replaceAll(' ', '_');
  if (['comidarapida', 'comida_rapida', 'comida'].includes(clave)) return 'comidaRapida';
  if (['cafeteria', 'cafetería'].includes(clave)) return 'cafeteria';
  if (['almacen', 'almacén'].includes(clave)) return 'almacen';
  return null;
}

/** Locales de un usuario, con respaldo al campo antiguo `local` (texto). */
export function localesDeUsuario(usuario) {
  const asignados = localesAsignados(usuario?.localAsignado);
  if (asignados.length > 0) return asignados;
  const legado = normalizarLocal(usuario?.local);
  return legado ? [legado] : [];
}

/**
 * Local cuyo horario (turnoDia / turnoNoche) se usa para validar el acceso de un usuario.
 * Delivery usa su propio horario ('delivery'); el resto, su primer local asignado.
 * Devuelve null si no tiene ninguno (quien llama usa LOCAL_POR_DEFECTO).
 */
export function localHorarioDeUsuario(usuario) {
  if (normalizarRol(usuario?.rol) === 'delivery') return 'delivery';
  return localesDeUsuario(usuario)[0] ?? null;
}

export const rutasPorLocal = {
  almacen: 'almacen',
  cafeteria: 'cafeteria',
  comidaRapida: 'comidaRapida',
};

export const opcionesRol = [
  { value: 'admin', label: 'administrador', rol: 'admin', local: 'Administrador' },

  { value: 'cocinero', label: 'cocinero', rol: 'cocinero', local: 'comidaRapida' },


  { value: 'cajero_almacen', label: 'cajero(almacén)', rol: 'cajero', local: 'almacen' },
  { value: 'cajero_comida_rapida', label: 'cajero(comida rápida)', rol: 'cajero', local: 'comidaRapida' },
  { value: 'cajero_cafeteria', label: 'cajero(cafetería)', rol: 'cajero', local: 'cafeteria' },
  { value: 'delivery', label: 'delivery', rol: 'delivery', local: 'delivery' },
  { value: 'supervisor', label: 'supervisor', rol: 'supervisor', local: null },
];

/**
 * Opciones del selector de rol (por ejemplo en Personal) que puede asignar `rolQuienAsigna`.
 * `valorActual` conserva la opción que ya tiene la cuenta que se edita, para que se siga viendo.
 */
export const opcionesRolAsignables = (rolQuienAsigna, valorActual = null) =>
  opcionesRol.filter((opcion) => opcion.value === valorActual || puedeAsignarRol(rolQuienAsigna, opcion.rol));

export const obtenerOpcionRol = (value) => {
  return opcionesRol.find((opcion) => opcion.value === value) || opcionesRol.find((opcion) => opcion.value === 'cajero_almacen');
};

export const obtenerValorRol = (usuario) => {
  if (!usuario) return 'cajero_almacen';
  const rol = normalizarRol(usuario.rol);
  if (rol === 'admin') return 'admin';
  if (rol === 'supervisor') return 'supervisor';
  if (rol === 'delivery') return 'delivery';

  if (rol === 'cocinero') return 'cocinero';

  const local = localesDeUsuario(usuario)[0];
  return opcionesRol.find((opcion) => opcion.rol === rol && opcion.local === local)?.value || 'cajero_almacen';
};

export const obtenerNombreRol = (usuario) => {
  return opcionesRol.find((opcion) => opcion.value === obtenerValorRol(usuario))?.label || usuario?.rol || 'Sin rol';
};

export const obtenerVistaInicial = (usuario) => {
  if (!usuario) return 'login';
  if (usuario.activo === false) return 'login';
  const rol = normalizarRol(usuario.rol);
  if (rol === 'admin' || rol === 'supervisor') return 'portal';
  if (rol === 'delivery') return 'delivery';

  if (rol === 'cocinero') return 'cocinero';

  if (rol === 'cajero') return 'portal';


  // otros roles: primer local asignado
  return rutasPorLocal[localesDeUsuario(usuario)[0]] || 'almacen';
};

export const normalizarRut = (rut) => String(rut || '').replace(/[^0-9k]/gi, '').toUpperCase();

export const formatearRut = (valor) => {
  const compacto = String(valor || '').replace(/[^0-9k]/gi, '').slice(0, 9).toUpperCase();
  if (compacto.length <= 1) return compacto;
  const cuerpo = compacto.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${cuerpo}-${compacto.slice(-1)}`;
};

export const rutConFormatoValido = (rut) => {
  return /^\d{1,2}\.\d{3}\.\d{3}-[\dkK]$/.test(rut.trim());
};

export const rutValido = (rut) => {
  if (!rutConFormatoValido(rut)) return false;

  const [numeroConPuntos, digitoIngresado] = rut.trim().split('-');
  const numero = numeroConPuntos.replaceAll('.', '');
  let suma = 0;
  let multiplicador = 2;

  for (let i = numero.length - 1; i >= 0; i -= 1) {
    suma += Number(numero[i]) * multiplicador;
    multiplicador = multiplicador === 7 ? 2 : multiplicador + 1;
  }

  const resto = 11 - (suma % 11);
  const digitoCalculado = resto === 11 ? '0' : resto === 10 ? 'K' : String(resto);

  return digitoCalculado === digitoIngresado.toUpperCase();
};

export const contrasenaSegura = (valor) => {
  return /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/.test(valor);
};

export const mensajeContrasenaSegura = 'La contraseña debe tener 8 caracteres, una mayúscula, una minúscula, un número y un símbolo.';


export const cerrarSesion = async (navigate) => {
  await signOut(auth);
  localStorage.removeItem('sesion');
  if (navigate) navigate('/login', { replace: true });
};