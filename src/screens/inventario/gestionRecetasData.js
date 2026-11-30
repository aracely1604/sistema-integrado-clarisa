// ─── Catálogo de ingredientes ─────────────────────────────────────────────────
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

// ─── Unidades por tipo ────────────────────────────────────────────────────────
export const UNIDADES_POR_TIPO = {
  peso: ['g', 'kg'],
  volumen: ['ml', 'L'],
  unidad: ['un'],
};

export const UNIDAD_DEFAULT_POR_TIPO = {
  peso: 'g',
  volumen: 'ml',
  unidad: 'un',
};

// ─── Equivalencias ────────────────────────────────────────────────────────────
export const EQUIVALENCIAS = {
  Papa: 150,
  Tomate: 180,
  Cebolla: 120,
  Palta: 250,
  Lechuga: 300,
};

// ─── Categorías de recetas ────────────────────────────────────────────────────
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

// ─── Recetas iniciales ────────────────────────────────────────────────────────
export const RECETAS_INICIALES = [];

// ─── Helpers ─────────────────────────────────────────────────────────────────

export function getIngredienteMeta(nombre) {
  return INGREDIENTES_DB.find((i) => i.nombre === nombre) || { tipo: 'peso' };
}

export function aUnidadBase(cantidad, unidad) {
  if (unidad === 'kg' || unidad === 'L') return cantidad * 1000;
  return cantidad;
}

export function formatCantidadIngrediente(ing) {
  const meta = getIngredienteMeta(ing.nombre);
  if (meta.tipo === 'unidad') {
    const singular = meta.labelSingular || 'unidad';
    const plural = meta.labelPlural || 'unidades';
    return `${ing.cantidad} ${ing.cantidad === 1 ? singular : plural}`;
  }
  return `${ing.cantidad} ${ing.unidad}`;
}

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
