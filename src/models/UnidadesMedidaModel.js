// ─── Unidad base ─────────────────────────────────────────────────────────────
export function unidadBaseDesdeUnidadMedida(unidadMedida) {
  if (unidadMedida === 'kilogramos' || unidadMedida === 'g') return 'g';
  if (unidadMedida === 'litros' || unidadMedida === 'ml') return 'ml';
  return 'uds';
}

// ─── Cantidades ──────────────────────────────────────────────────────────────
export function convertirACantidadBase(cantidadIngresada, unidadBase) {
  const num = Number(cantidadIngresada) || 0;
  if (unidadBase === 'g' || unidadBase === 'ml') return Math.round(num * 1000);
  return Math.round(num);
}

export function convertirBaseAIngreso(cantidadBase, unidadBase) {
  const num = Number(cantidadBase) || 0;
  if (unidadBase === 'g' || unidadBase === 'ml') {
    return Math.round((num / 1000) * 100) / 100;
  }
  return num;
}

// ─── Valor unitario ──────────────────────────────────────────────────────────
export function convertirValorUnitarioABase(valorPorUnidadIngreso, unidadBase) {
  const num = Number(valorPorUnidadIngreso) || 0;
  if (unidadBase === 'g' || unidadBase === 'ml') return num / 1000;
  return num;
}

export function convertirValorUnitarioAIngreso(valorPorUnidadBase, unidadBase) {
  const num = Number(valorPorUnidadBase) || 0;
  if (unidadBase === 'g' || unidadBase === 'ml') return num * 1000;
  return num;
}
// ─── Contenido por unidad ────────────────────────────────────────────────────
// Un producto por unidad (ej: bolsa de arroz) usado en recetas puede declarar cuánto contiene cada unidad
// (en g o ml). Su stock SIEMPRE se guarda en unidades; la receta (en g/ml) se convierte con este dato.
// Si el producto no se usa en recetas, o no declara contenido, funciona como cualquier producto por unidad.

export const redondear = (valor, decimales = 6) => {
  const f = 10 ** decimales;
  return Math.round((Number(valor) || 0) * f) / f;
};

export const UNIDADES_CONTENIDO = [
  { value: 'g',  label: 'g',  base: 'g',  factor: 1 },
  { value: 'kg', label: 'kg', base: 'g',  factor: 1000 },
  { value: 'ml', label: 'ml', base: 'ml', factor: 1 },
  { value: 'L',  label: 'L',  base: 'ml', factor: 1000 },
  { value: 'ud', label: 'ud', base: 'ud', factor: 1 },
];

// Lo que se ingresa (valor + unidad) → lo que se guarda (g o ml). Vacío = sin contenido definido.
export function contenidoDesdeIngreso(valor, unidad) {
  const texto = String(valor ?? '').trim().replace(',', '.');
  if (texto === '') return { contenidoPorUnidad: 0, unidadContenido: null };
  const def = UNIDADES_CONTENIDO.find((u) => u.value === unidad);
  const num = Number(texto);
  if (!def || !Number.isFinite(num) || num <= 0) {
    const err = new Error('Contenido por unidad inválido');
    err.errores = { contenidoPorUnidad: 'Ingresa un número mayor que 0 (ej: 1 kg)' };
    throw err;
  }
  return { contenidoPorUnidad: redondear(num * def.factor, 3), unidadContenido: def.base };
}

// Lo guardado (g o ml) → lo que se muestra en el campo
export function ingresoDesdeContenido(contenidoBase, unidadBase) {
  const c = Number(contenidoBase) || 0;
  const base = unidadBase === 'ml' ? 'ml' : unidadBase === 'ud' ? 'ud' : 'g';
  if (c <= 0) return { valor: '', unidad: base };
  if (base === 'ud') return { valor: String(c), unidad: 'ud' };
  if (c >= 1000) return { valor: String(redondear(c / 1000, 3)), unidad: base === 'g' ? 'kg' : 'L' };
  return { valor: String(c), unidad: base };
}

// 1500 g → "1,5 kg" · 250 ml → "250 ml" · 4,85 → "4,85 uds"
export function formatearCantidadBase(cantidad, unidadBase) {
  const n = Number(cantidad) || 0;
  const fmt = (v) => v.toLocaleString('es-CL', { maximumFractionDigits: 2 });
  if (unidadBase === 'g')  return n >= 1000 ? `${fmt(n / 1000)} kg` : `${fmt(n)} g`;
  if (unidadBase === 'ml') return n >= 1000 ? `${fmt(n / 1000)} L`  : `${fmt(n)} ml`;
  return `${fmt(n)} uds`;
}

// Contenido (g/ml por unidad) que aplica a este producto; 0 si no aplica
export function contenidoDeProducto(producto) {
  if (!producto || producto.unidadMedida !== 'unidad' || producto.usoReceta !== true) return 0;
  const c = Number(producto.contenidoPorUnidad) || 0;
  return c > 0 ? c : 0;
}

export function unidadDeContenido(producto) {
  if (producto?.unidadContenido === 'ml') return 'ml';
  if (producto?.unidadContenido === 'ud') return 'ud';
  return 'g';
}

// Stock expresado en la unidad de la receta (g/ml). Sin contenido, es el stock tal cual.
export function stockEnBaseReceta(producto) {
  const stock = Number(producto?.stockActual) || 0;
  const c = contenidoDeProducto(producto);
  return c > 0 ? redondear(stock * c, 3) : stock;
}

// Cantidad de la receta (g/ml) → cuánto descontar del stock del producto (en sus unidades)
export function convertirConsumoAStock(cantidadBaseReceta, contenido) {
  const c = Number(contenido) || 0;
  return c > 0 ? redondear((Number(cantidadBaseReceta) || 0) / c) : Number(cantidadBaseReceta) || 0;
}

// ─── Contenido según la unidad que pide el ingrediente ───────────────────────
// El contenido de cada unidad del producto puede estar en g, ml o ud (ej: bolsa de 1 kg, botella de 500 ml,
// bandeja de 30 huevos → 30 ud). Un ingrediente de receta pide g, ml o unidad:
//  · mismo tipo (g↔g, ml↔ml, ud↔unidad) → se convierte con el contenido por unidad
//  · ingrediente "por unidad" y contenido en g/ml → se descuentan unidades enteras, sin conversión
//  · cualquier otra combinación (ej: contenido en ud y receta en g) → incompatible
export function baseDeIngrediente(unidadIngrediente) {
  if (unidadIngrediente === 'g' || unidadIngrediente === 'kilogramos') return 'g';
  if (unidadIngrediente === 'ml' || unidadIngrediente === 'litros') return 'ml';
  return 'ud';
}

export function contenidoParaIngrediente(producto, unidadIngrediente) {
  const c = contenidoDeProducto(producto);
  if (c <= 0) return 0;
  return unidadDeContenido(producto) === baseDeIngrediente(unidadIngrediente) ? c : 0;
}

// El producto declara su contenido en una unidad que la receta no puede comparar: no se puede usar
export function contenidoIncompatible(producto, unidadIngrediente) {
  if (contenidoDeProducto(producto) <= 0) return false;
  const base = baseDeIngrediente(unidadIngrediente);
  if (base === 'ud') return false;
  return unidadDeContenido(producto) !== base;
}

// Stock del producto expresado en la unidad que pide este ingrediente
export function stockParaIngrediente(producto, unidadIngrediente) {
  const stock = Number(producto?.stockActual) || 0;
  const c = contenidoParaIngrediente(producto, unidadIngrediente);
  return c > 0 ? redondear(stock * c, 3) : stock;
}

// ─── Contenido efectivo de un producto en un local ───────────────────────────
// El contenido por unidad es del producto GLOBAL (igual en todos los locales).
// Si el global aún no lo tiene, se usa el valor antiguo guardado en el local (compatibilidad).
export function contenidoEfectivo(global, local) {
  if (Number(global?.contenidoPorUnidad) > 0) {
    return { contenidoPorUnidad: Number(global.contenidoPorUnidad), unidadContenido: global.unidadContenido ?? null };
  }
  return { contenidoPorUnidad: Number(local?.contenidoPorUnidad) || 0, unidadContenido: local?.unidadContenido ?? null };
}