import { TURNOS, LOCAL_LABELS, localesAsignados, normalizarRol, etiquetaRol } from './authModel';

// ─── Historial de cambios de una cuenta ───────────────────────────────────────
// Se guarda en: usuarios/{uid}/historialCambios/{idAutomatico}
//
// Cada documento representa UN movimiento sobre la cuenta:
// {
//   tipo:        'creacion' | 'aprobacion' | 'edicion' | 'estado',
//   fecha:       '2026-11-29T15:04:05.000Z'   (ISO; día y hora del cambio)
//   realizadoPor:{ uid, nombre, email, rol }  (quién hizo el cambio)
//   cambios:     [{ campo, etiqueta, anterior, nuevo }]   (qué cambió; textos ya legibles)
// }
// Los registros son un log: solo se crean, nunca se editan ni se borran.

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

// Campos de la cuenta que se auditan. Para auditar otro campo basta con agregarlo aquí.
//   clave:    valor normalizado que se usa para decidir si realmente cambió.
//   formatear: texto legible que se guarda en el historial.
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

/** Datos de quien hace el cambio, listos para guardar (Firestore no admite undefined). */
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

/**
 * Compara `antes` con `despues` y devuelve solo lo que cambió.
 * Solo se comparan los campos auditados que vienen en `despues`
 * (así un cambio parcial como { activo: false } no genera falsos cambios).
 */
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

/** Valores iniciales de una cuenta nueva (creación o aprobación de solicitud). */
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