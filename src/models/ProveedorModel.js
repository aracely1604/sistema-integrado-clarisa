// ─── Constantes ──────────────────────────────────────────────────────────────
const NOMBRE_REGEX = /^[A-Za-zÁÉÍÓÚÑÜáéíóúñü]+(?:\s[A-Za-zÁÉÍÓÚÑÜáéíóúñü]+)*$/;

const TELEFONO_REGEX = /^9\d{8}$/;

export const DIAS_SEMANA_KEYS = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];

// ─── Validaciones de contacto ────────────────────────────────────────────────
export function validarNombreContacto(nombre) {
  return NOMBRE_REGEX.test((nombre ?? '').trim());
}

export function validarTelefono(telefono) {
  return TELEFONO_REGEX.test(limpiarTelefono(telefono));
}

export function limpiarTelefono(telefono) {
  return (telefono ?? '').toString().replace(/[\s-]/g, '').replace(/^(\+?56)/, '');
}

// ─── Días de visita ──────────────────────────────────────────────────────────
export function validarDias(dias) {
  return Array.isArray(dias) && dias.length > 0;
}

export function diasArrayToObjeto(dias = []) {
  const objeto = {};
  DIAS_SEMANA_KEYS.forEach((key, idx) => {
    objeto[key] = Array.isArray(dias) && dias.includes(idx);
  });
  return objeto;
}

export function diasObjetoToArray(diasObjeto) {
  if (Array.isArray(diasObjeto)) return diasObjeto;
  return DIAS_SEMANA_KEYS.reduce((acc, key, idx) => {
    if (diasObjeto?.[key]) acc.push(idx);
    return acc;
  }, []);
}

// ─── Presentación ────────────────────────────────────────────────────────────
export function nombreProveedor(proveedor) {
  return (proveedor?.empresa ?? '').trim() || (proveedor?.nombre ?? '').trim() || 'Proveedor';
}

export function getInitials(nombre) {
  return (nombre ?? '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(w => w[0] ?? '')
    .join('')
    .toUpperCase();
}


// ─── Duplicados ──────────────────────────────────────────────────────────────
// Compara sin mayúsculas, tildes, signos ni espacios repetidos: "Distribuidora  Central S.p.A" = "distribuidora central spa".
export function claveEmpresa(empresa) {
  return (empresa ?? '')
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Devuelve { empresa?, telefono? } si algún proveedor de la lista ya usa esa empresa o ese teléfono.
export function detectarDuplicados(proveedores, { empresa, telefono }, idExcluir = null) {
  const errores = {};
  const claveNueva = claveEmpresa(empresa);
  const telNuevo = limpiarTelefono(telefono);

  (proveedores ?? []).forEach((p) => {
    if (idExcluir && p.id === idExcluir) return;
    if (claveNueva && !errores.empresa && claveEmpresa(p.empresa) === claveNueva) {
      errores.empresa = 'Ya existe un proveedor con ese nombre de empresa';
    }
    if (telNuevo && !errores.telefono && limpiarTelefono(p.telefono) === telNuevo) {
      errores.telefono = `Ese teléfono ya está registrado (${nombreProveedor(p)})`;
    }
  });
  return errores;
}

// ─── Validaciones de proveedor ───────────────────────────────────────────────
export function validarDatosContacto({ nombre, telefono }) {
  const errores = {};

  if (!nombre || !nombre.trim()) {
    errores.nombre = 'El nombre es obligatorio';
  } else if (!validarNombreContacto(nombre)) {
    errores.nombre = 'El nombre no puede contener números ni caracteres especiales';
  }

  if (!telefono || !telefono.trim()) {
    errores.telefono = 'El teléfono es obligatorio';
  } else if (!validarTelefono(telefono)) {
    errores.telefono = 'Debe empezar en 9 y tener 9 dígitos en total (ej: 912345678)';
  }

  return errores;
}

export function validarProveedorGlobal({ nombre, empresa, telefono }) {
  const errores = validarDatosContacto({ nombre, telefono });
  if (!empresa || !empresa.trim()) {
    errores.empresa = 'La empresa es obligatoria';
  }
  return errores;
}

export function validarProveedor({ nombre, telefono, dias }) {
  const errores = validarDatosContacto({ nombre, telefono });

  if (!validarDias(dias)) {
    errores.dias = 'Selecciona al menos un día de visita';
  }

  return errores;
}

// ─── Modelo de proveedor ─────────────────────────────────────────────────────
export class ProveedorModel {
  constructor({
    id = '',
    nombre = '',
    empresa = '',
    telefono = '',
    dias = [],
    locales = [],
    activo = true,
  } = {}) {
    this.id = id;
    this.nombre = nombre;
    this.empresa = empresa;
    this.telefono = telefono;
    this.dias = dias;
    this.locales = locales;
    this.activo = activo;
  }

  get initials() {
    return getInitials(nombreProveedor(this));
  }

  get tipo() {
    return this.empresa;
  }

  toFirebaseProveedor() {
    return {
      nombre: this.nombre,
      empresa: this.empresa,
      telefono: this.telefono,
    };
  }

  toFirebaseAsignacion() {
    return {
      activo: this.activo,
      dias: diasArrayToObjeto(this.dias),
    };
  }

  static fromFirebase(local, id, datosProveedor = {}, datosAsignacion = {}) {
    return new ProveedorModel({
      id,
      nombre: datosProveedor?.nombre ?? '',
      empresa: datosProveedor?.empresa ?? '',
      telefono: datosProveedor?.telefono ?? '',
      dias: diasObjetoToArray(datosAsignacion?.dias),
      locales: [local],
      activo: datosAsignacion?.activo ?? true,
    });
  }
}