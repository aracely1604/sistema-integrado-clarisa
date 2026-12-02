import { TURNOS, LOCAL_LABELS, localesAsignados, normalizarRol, etiquetaRol } from './authModel';

// ─── Historial de cambios de una cuenta ───────────────────────────────────────

// ─── Constantes ──────────────────────────────────────────────────────────────
export const SUBCOLECCION_HISTORIAL_CAMBIOS = 'historialCambios';

export const TIPOS_CAMBIO = {
  CREACION: 'creacion',
  APROBACION: 'aprobacion',
  EDICION: 'edicion',
  ESTADO: 'estado',
};

export const ETIQUETAS_TIPO_CAMBIO = {
  creacion: 'Cuenta creada',
  aprobacion: 'Solicitud aprobada',
  edicion: 'Cambio de rol o acceso',
  estado: 'Cuenta activada o desactivada',
};

// ─── Campos auditados ────────────────────────────────────────────────────────
export const CAMPOS_AUDITADOS = {
  rol: {
    etiqueta: 'Rol',
    clave: (v) => normalizarRol(v) || null,
    formatear: (v) => (v ? etiquetaRol(v) : '—'),
  },
  localAsignado: {
    etiqueta: 'Locales',
    clave: (v) => localesAsignados(v).sort().join('|'),
    formatear: (v) => {
      const locales = localesAsignados(v);
      return locales.length ? locales.map((l) => LOCAL_LABELS[l] ?? l).join(', ') : 'Ninguno';
    },
  },
  turno: {
    etiqueta: 'Turno',
    clave: (v) => v ?? null,
    formatear: (v) => (v ? (TURNOS[v]?.label ?? v) : 'Sin turno'),
  },
  activo: {
    etiqueta: 'Cuenta',
    clave: (v) => v !== false,
    formatear: (v) => (v === false ? 'Inactiva' : 'Activa'),
  },
  restriccionHorario: {
    etiqueta: 'Restricción por horario',
    clave: (v) => !!v,
    formatear: (v) => (v ? 'Sí' : 'No'),
  },
};

// ─── Cálculo de cambios ──────────────────────────────────────────────────────
export function describirActor(usuario) {
  const nombre = [usuario?.nombre, usuario?.apellido].filter(Boolean).join(' ')
    || usuario?.user || usuario?.email || 'Desconocido';
  return {
    uid: usuario?.uid ?? usuario?.id ?? null,
    nombre,
    email: usuario?.email ?? null,
    rol: normalizarRol(usuario?.rol) || null,
  };
}

export function calcularCambios(antes, despues) {
  return Object.entries(CAMPOS_AUDITADOS)
    .filter(([campo]) => despues && Object.prototype.hasOwnProperty.call(despues, campo))
    .filter(([campo, def]) => def.clave(antes?.[campo]) !== def.clave(despues[campo]))
    .map(([campo, def]) => ({
      campo,
      etiqueta: def.etiqueta,
      anterior: def.formatear(antes?.[campo]),
      nuevo: def.formatear(despues[campo]),
    }));
}

export function cambiosIniciales(cuenta) {
  return ['rol', 'localAsignado', 'turno'].map((campo) => ({
    campo,
    etiqueta: CAMPOS_AUDITADOS[campo].etiqueta,
    anterior: '—',
    nuevo: CAMPOS_AUDITADOS[campo].formatear(cuenta?.[campo]),
  }));
}

export function construirRegistroCambio({ tipo = TIPOS_CAMBIO.EDICION, cambios, realizadoPor }) {
  return {
    tipo,
    fecha: new Date().toISOString(),
    realizadoPor: describirActor(realizadoPor),
    cambios,
  };
}