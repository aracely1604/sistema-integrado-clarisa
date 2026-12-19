// ─── Configuración inicial ───
export const DEFAULT_VIEW = 'login';

export const DEFAULT_ADMIN = {
  user: 'admin',
  pass: 'admin',
  nombre: 'Administrador',
  apellido: 'General',
  rut: 'admin',
  rol: 'administrador',
  local: 'Administrador',
};

// ─── Vista actual ───
export const obtenerVistaGuardada = () => {
  return localStorage.getItem('currentView') || DEFAULT_VIEW;
};

export const guardarVistaActual = (view) => {
  localStorage.setItem('currentView', view);
};

// ─── Usuarios ───
export const asegurarAdminInicial = () => {
  if (!localStorage.getItem('usuarios')) localStorage.setItem('usuarios', JSON.stringify([]));
};

// ─── Notificaciones ───
export const crearToast = (message, type = 'info') => {
  return { message, type };
};
