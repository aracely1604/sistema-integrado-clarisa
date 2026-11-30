// ─── Catálogo de ingredientes ─────────────────────────────────────────────────
// Cada ingrediente define su `tipo` de medida:
//   - 'peso'   → el usuario ingresa un número libre y elige la unidad: g o kg
//   - 'volumen'→ el usuario ingresa un número libre y elige la unidad: ml o L
//   - 'unidad' → el usuario ingresa solo un número entero (sin conversión),
//                mostrado con la etiqueta singular/plural indicada.
// Esto reemplaza el antiguo esquema de "medidas" fijas (ej. '100gr','250gr'),
// que limitaba al usuario a un puñado de valores predefinidos.

export const INGREDIENTES_DB = [
  { nombre: 'Papa', tipo: 'peso' },
  { nombre: 'Pollo', tipo: 'peso' },
  { nombre: 'Carne de hamburguesa', tipo: 'peso' },
  { nombre: 'Salchicha', tipo: 'unidad', labelSingular: 'unidad', labelPlural: 'unidades' },
  { nombre: 'Huevo', tipo: 'unidad', labelSingular: 'unidad', labelPlural: 'unidades' },
  { nombre: 'Pan de hamburguesa', tipo: 'unidad', labelSingular: 'unidad', labelPlural: 'unidades' },
  { nombre: 'Queso', tipo: 'unidad', labelSingular: 'lámina', labelPlural: 'láminas' },
  { nombre: 'Jamón', tipo: 'peso' },
  { nombre: 'Tomate', tipo: 'peso' },
  { nombre: 'Cebolla', tipo: 'peso' },
  { nombre: 'Lechuga', tipo: 'peso' },
  { nombre: 'Palta', tipo: 'peso' },
  { nombre: 'Arroz', tipo: 'peso' },
  { nombre: 'Aceite', tipo: 'volumen' },
  { nombre: 'Mayonesa', tipo: 'volumen' },
  { nombre: 'Ketchup', tipo: 'volumen' },
  { nombre: 'Mostaza', tipo: 'volumen' },
  { nombre: 'Sal', tipo: 'peso' },
  { nombre: 'Bebida', tipo: 'volumen' },
  { nombre: 'Leche', tipo: 'volumen' },
  { nombre: 'Café', tipo: 'peso' },
  { nombre: 'Harina', tipo: 'peso' },
  { nombre: 'Mantequilla', tipo: 'peso' },
  { nombre: 'Agua', tipo: 'volumen' },
];

// Unidades seleccionables según el tipo de ingrediente
export const UNIDADES_POR_TIPO = {
  peso: ['g', 'kg'],
  volumen: ['ml', 'L'],
  unidad: ['un'],
};

// Unidad por defecto al elegir un ingrediente nuevo
export const UNIDAD_DEFAULT_POR_TIPO = {
  peso: 'g',
  volumen: 'ml',
  unidad: 'un',
};

// Gramos aproximados que equivalen a "1 unidad" de estos ingredientes por peso
// (se usa solo para mostrar un estimado de unidades en el detalle de la receta)
export const EQUIVALENCIAS = {
  Papa: 150,
  Tomate: 180,
  Cebolla: 120,
  Palta: 250,
  Lechuga: 300,
};

export const CATEGORIAS_RECETAS = [
  { nombre: 'Papas y frituras', items: ['Papas fritas', 'Papas con pollo', 'Salchipapas', 'Nuggets con papas'] },
  { nombre: 'Pollo', items: ['Pollo frito', 'Pollo al plato', 'Pollo con papas', 'Pollo con arroz'] },
  { nombre: 'Sándwiches', items: ['Sándwich de pollo', 'Sándwich de carne', 'Sándwich mixto'] },
  { nombre: 'Platos preparados', items: ['Pollo con arroz', 'Pollo con ensalada', 'Menú del día'] },
  { nombre: 'Panadería', items: ['Pan', 'Croissant', 'Tostadas', 'Sándwiches simples'] },
  { nombre: 'Pastelería', items: ['Tortas', 'Kuchen', 'Muffins', 'Galletas'] },
  { nombre: 'Bebidas calientes', items: ['Café espresso', 'Café latte', 'Cappuccino', 'Té', 'Chocolate caliente'] },
  { nombre: 'Bebidas frías', items: ['Jugos', 'Batidos', 'Café frío'] },
];

// Las recetas del local se cargan desde los datos reales.\n// Cada ingrediente ahora es { nombre, cantidad, unidad } con cantidad numérica libre.
export const RECETAS_INICIALES = [];

// ─── Helpers ─────────────────────────────────────────────────────────────────

export function getIngredienteMeta(nombre) {
  return INGREDIENTES_DB.find((i) => i.nombre === nombre) || { tipo: 'peso' };
}

// Convierte una cantidad+unidad de un ingrediente de tipo 'peso' o 'volumen' a
// su unidad base (gramos o mililitros) para poder compararla/sumarla.
export function aUnidadBase(cantidad, unidad) {
  if (unidad === 'kg' || unidad === 'L') return cantidad * 1000;
  return cantidad;
}

// Texto legible para un ingrediente de receta: "500 g", "0.5 kg", "2 láminas"...
export function formatCantidadIngrediente(ing) {
  const meta = getIngredienteMeta(ing.nombre);
  if (meta.tipo === 'unidad') {
    const singular = meta.labelSingular || 'unidad';
    const plural = meta.labelPlural || 'unidades';
    return `${ing.cantidad} ${ing.cantidad === 1 ? singular : plural}`;
  }
  return `${ing.cantidad} ${ing.unidad}`;
}

// Estimado de unidades físicas para ingredientes de peso con equivalencia
// conocida (ej. "500 g de Papa" → "aprox. 3 unidades")
export function calcularUnidadesAprox(ing) {
  const meta = getIngredienteMeta(ing.nombre);
  if (meta.tipo !== 'peso') return null;
  const equivalencia = EQUIVALENCIAS[ing.nombre];
  if (!equivalencia) return null;
  const gramos = aUnidadBase(ing.cantidad, ing.unidad);
  const unidades = Math.round(gramos / equivalencia);
  if (unidades <= 0) return null;
  return `aprox. ${unidades} ${unidades === 1 ? 'unidad' : 'unidades'}`;
}
