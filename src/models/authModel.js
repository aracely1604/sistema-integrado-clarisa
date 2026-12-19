import { signOut } from 'firebase/auth';
import { logoutEmpleado } from '../controllers/AuthControl';
import { auth } from '../firebase';
import { ROLES_TEMA, LOCALES_TEMA } from '../theme/tema';



// ─── Locales ──────────────────────────────────────────────────────────────────
export const LOCALES_LIST = ['comidaRapida', 'almacen', 'cafeteria'];

export const LOCAL_LABELS = { comidaRapida: 'Comida Rápida', almacen: 'Almacén', cafeteria: 'Cafetería' };

// Los colores de cada local se definen UNA vez en theme/tema.js
export const LOCAL_COLORS = {
  comidaRapida: LOCALES_TEMA.comidaRapida,
  almacen:      LOCALES_TEMA.almacen,
  cafeteria:    LOCALES_TEMA.cafeteria,
};

// ─── Roles ────────────────────────────────────────────────────────────────────
// Los colores (bg / text) de cada rol se definen UNA vez en theme/tema.js
export const ROLES = {
  administrador: { label: 'Administrador', ...ROLES_TEMA.administrador, unSoloLocal: false, tieneTurno: false },
  supervisor: { label: 'Supervisor',    ...ROLES_TEMA.supervisor, unSoloLocal: false, tieneTurno: false },
  cajero:     { label: 'Cajero',        ...ROLES_TEMA.cajero,     unSoloLocal: true,  tieneTurno: true  },
  cocinero:   { label: 'Cocinero',      ...ROLES_TEMA.cocinero,   unSoloLocal: true,  tieneTurno: true  },
  delivery:   { label: 'Delivery',      ...ROLES_TEMA.delivery,   unSoloLocal: true,  tieneTurno: true  },
};

export const ROL_ADMIN = 'administrador';
export const ROL_SUPERVISOR = 'supervisor';

// Las cuentas antiguas pueden tener guardado 'admin': se lee como 'administrador'.
export function normalizarRol(rol) {
  const clave = String(rol ?? '').trim().toLowerCase();
  return clave === 'admin' ? ROL_ADMIN : clave;
}

export const esAdministrador = (rol) => normalizarRol(rol) === ROL_ADMIN;
export const esSupervisor = (rol) => normalizarRol(rol) === ROL_SUPERVISOR;
export const puedeGestionarCuentas = (rol) => esAdministrador(rol) || esSupervisor(rol);

export function etiquetaRol(rol) {
  const clave = normalizarRol(rol);
  return ROLES[clave]?.label || (clave ? clave.charAt(0).toUpperCase() + clave.slice(1) : 'Sin rol');
}

export function puedeAsignarRol(rolQuienAsigna, rolAAsignar) {
  const quien = normalizarRol(rolQuienAsigna);
  const aAsignar = normalizarRol(rolAAsignar);
  if (!ROLES[aAsignar]) return false;
  if (aAsignar === ROL_ADMIN) return false;
  if (quien === ROL_ADMIN) return true;
  if (quien === ROL_SUPERVISOR) return aAsignar !== ROL_SUPERVISOR;
  return false;
}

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

export function construirLocalAsignado(localesSeleccionados) {
  const obj = {};
  LOCALES_LIST.forEach((loc) => { obj[loc] = localesSeleccionados.includes(loc); });
  return obj;
}

export function normalizarLocal(valor) {
  const clave = String(valor || '').trim().toLowerCase().replaceAll(' ', '_');
  if (['comidarapida', 'comida_rapida', 'comida'].includes(clave)) return 'comidaRapida';
  if (['cafeteria', 'cafetería'].includes(clave)) return 'cafeteria';
  if (['almacen', 'almacén'].includes(clave)) return 'almacen';
  return null;
}

export function localesDeUsuario(usuario) {
  const asignados = localesAsignados(usuario?.localAsignado);
  if (asignados.length > 0) return asignados;
  const legado = normalizarLocal(usuario?.local);
  return legado ? [legado] : [];
}

export function localHorarioDeUsuario(usuario) {
  if (normalizarRol(usuario?.rol) === 'delivery') return 'delivery';
  return localesDeUsuario(usuario)[0] ?? null;
}

// ─── Rutas y opciones de rol ─────────────────────────────────────────────────
export const rutasPorLocal = {
  almacen: 'almacen',
  cafeteria: 'cafeteria',
  comidaRapida: 'comidaRapida',
};

export const opcionesRol = [
  { value: ROL_ADMIN, label: 'administrador', rol: ROL_ADMIN, local: 'Administrador' },

  { value: 'cocinero', label: 'cocinero', rol: 'cocinero', local: 'comidaRapida' },


  { value: 'cajero_almacen', label: 'cajero(almacén)', rol: 'cajero', local: 'almacen' },
  { value: 'cajero_comida_rapida', label: 'cajero(comida rápida)', rol: 'cajero', local: 'comidaRapida' },
  { value: 'cajero_cafeteria', label: 'cajero(cafetería)', rol: 'cajero', local: 'cafeteria' },
  { value: 'delivery', label: 'delivery', rol: 'delivery', local: 'delivery' },
  { value: 'supervisor', label: 'supervisor', rol: 'supervisor', local: null },
];

export const opcionesRolAsignables = (rolQuienAsigna, valorActual = null) =>
  opcionesRol.filter((opcion) => opcion.value === valorActual || puedeAsignarRol(rolQuienAsigna, opcion.rol));

export const obtenerOpcionRol = (value) => {
  return opcionesRol.find((opcion) => opcion.value === value) || opcionesRol.find((opcion) => opcion.value === 'cajero_almacen');
};

export const obtenerValorRol = (usuario) => {
  if (!usuario) return 'cajero_almacen';
  const rol = normalizarRol(usuario.rol);
  if (rol === ROL_ADMIN) return ROL_ADMIN;
  if (rol === 'supervisor') return 'supervisor';
  if (rol === 'delivery') return 'delivery';

  if (rol === 'cocinero') return 'cocinero';

  const local = localesDeUsuario(usuario)[0];
  return opcionesRol.find((opcion) => opcion.rol === rol && opcion.local === local)?.value || 'cajero_almacen';
};

export const obtenerNombreRol = (usuario) => {
  return opcionesRol.find((opcion) => opcion.value === obtenerValorRol(usuario))?.label || usuario?.rol || 'Sin rol';
};

// ─── Vista inicial ───────────────────────────────────────────────────────────
export const obtenerVistaInicial = (usuario) => {
  if (!usuario) return 'login';
  if (usuario.activo === false) return 'login';
  const rol = normalizarRol(usuario.rol);
  if (rol === ROL_ADMIN || rol === 'supervisor') return 'portal';
  if (rol === 'delivery') return 'delivery';

  if (rol === 'cocinero') return 'cocinero';

  if (rol === 'cajero') return 'portal';


  return rutasPorLocal[localesDeUsuario(usuario)[0]] || 'almacen';
};

// ─── RUT ─────────────────────────────────────────────────────────────────────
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

// ─── Contraseña ──────────────────────────────────────────────────────────────
export const contrasenaSegura = (valor) => {
  return /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/.test(valor);
};

export const mensajeContrasenaSegura = 'La contraseña debe tener 8 caracteres, una mayúscula, una minúscula, un número y un símbolo.';


// ─── Sesión ──────────────────────────────────────────────────────────────────
// Todos los botones de salida pasan por aquí, así la salida siempre queda en el historial.
export const cerrarSesion = async (navigate) => {
  await logoutEmpleado();
  await signOut(auth);
  localStorage.removeItem('sesion');
  if (navigate) navigate('/login', { replace: true });
};