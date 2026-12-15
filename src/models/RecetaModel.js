// ─── Model: Receta Global ─────────────────────────────────────────────────

// ─── Unidades de medida permitidas ──────────────────────────────────────────
export const UNIDADES_MEDIDA_RECETA = [
  { value: 'unidad', label: 'unidad' },
  { value: 'g',      label: 'g' },
  { value: 'ml',     label: 'ml' },
];

const UNIDADES_MEDIDA_VALIDAS = UNIDADES_MEDIDA_RECETA.map(u => u.value);

// ─── Forma base de los datos (referencia / defaults del formulario) ────────
export const RECETA_FORM_INIT = {
  nombre: '',
  ingredientes: [],
  imagenUrl: '',
  imagenPath: '',
};

// ─── Desde Firestore ────────────────────────────────────────────────────────
// Igual que ProductoModel.fromFirebase: la receta siempre trae `imagenUrl` e `imagenPath`
// (vacías si todavía no tiene foto), así quien la use no tiene que revisar si existen.
export function recetaDesdeFirebase(id, data = {}) {
  return {
    id,
    ...data,
    imagenUrl:  data.imagenUrl  ?? '',
    imagenPath: data.imagenPath ?? '',
  };
}

export function crearIngredienteVacio() {
  return {
    id: generarIdIngrediente(),
    nombre: '',
    cantidad: '',
    unidadMedida: 'unidad',
    equivalencia: '',
  };
}

// ─── Generación de ids ──────────────────────────────────────────────────────
export function generarIdIngrediente() {
  return (crypto?.randomUUID?.() ?? `ing_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);
}

// ─── Normalización (para comparar duplicados ignorando mayúsculas/espacios) ─
export function normalizarTexto(valor) {
  return (valor ?? '').trim().toLowerCase();
}

// ─── Validación de un ingrediente individual ────────────────────────────────
export function validarIngrediente(ingrediente) {
  const errores = {};

  if (!normalizarTexto(ingrediente.nombre)) {
    errores.nombre = 'El nombre del ingrediente es obligatorio';
  }

  const cantidad = Number(ingrediente.cantidad);
  if (ingrediente.cantidad === '' || ingrediente.cantidad === null || ingrediente.cantidad === undefined) {
    errores.cantidad = 'La cantidad es obligatoria';
  } else if (Number.isNaN(cantidad) || cantidad <= 0) {
    errores.cantidad = 'La cantidad debe ser mayor que cero';
  }

  if (!UNIDADES_MEDIDA_VALIDAS.includes(ingrediente.unidadMedida)) {
    errores.unidadMedida = 'Selecciona una unidad de medida válida';
  }


  return errores;
}

// ─── Validación completa de la receta ───────────────────────────────────────
export function validarReceta(receta, recetasExistentes = [], idRecetaActual = null) {
  const errores = {};
  const erroresIngredientes = [];

  if (!normalizarTexto(receta.nombre)) {
    errores.nombre = 'El nombre del producto elaborado es obligatorio';
  } else {
    const nombreNormalizado = normalizarTexto(receta.nombre);
    const existeDuplicado = recetasExistentes.some(r =>
      r.id !== idRecetaActual && normalizarTexto(r.nombre) === nombreNormalizado
    );
    if (existeDuplicado) {
      errores.nombre = 'Ya existe un producto elaborado con este nombre';
    }
  }

  const ingredientes = receta.ingredientes ?? [];

  if (ingredientes.length === 0) {
    errores.ingredientes = 'Debe existir al menos un ingrediente';
  }

  ingredientes.forEach((ingrediente, index) => {
    const erroresIng = validarIngrediente(ingrediente);
    if (Object.keys(erroresIng).length > 0) {
      erroresIngredientes[index] = erroresIng;
    }
  });

  const nombresVistos = new Set();
  ingredientes.forEach((ingrediente, index) => {
    const nombreNormalizado = normalizarTexto(ingrediente.nombre);
    if (!nombreNormalizado) return;
    if (nombresVistos.has(nombreNormalizado)) {
      erroresIngredientes[index] = {
        ...erroresIngredientes[index],
        nombre: 'Ingrediente repetido en este producto elaborado',
      };
    }
    nombresVistos.add(nombreNormalizado);
  });

  if (erroresIngredientes.some(e => e && Object.keys(e).length > 0)) {
    errores.ingredientesDetalle = erroresIngredientes;
  }

  return errores;
}

export function esRecetaValida(errores) {
  return Object.keys(errores).length === 0;
}