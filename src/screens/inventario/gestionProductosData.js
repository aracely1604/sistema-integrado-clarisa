// Conversión de unidades: vive en un solo lugar y se re-exporta acá para no romper los imports existentes.
// ⚠️ Ajusta la ruta si este archivo no está dos niveles bajo src (igual que '../../models/RecetaLocalModel').
export {
  unidadBaseDesdeUnidadMedida,
  convertirACantidadBase,
  convertirBaseAIngreso,
  convertirValorUnitarioABase,
  convertirValorUnitarioAIngreso,
} from '../../models/UnidadesMedidaModel';

// Estado inicial vacío; la vista usa los datos cargados desde Firebase.


export const PRODUCTOS_INICIALES = [];

export const HISTORIALES = {};

// Pensadas para cubrir los 3 tipos de locales (comida rápida, cafetería y almacén)
export const CATEGORIAS = [
  'Abarrotes',
  'Lácteos',
  'Bebidas',
  'Congelados',
  'Panadería y pastelería',
  'Carnes y embutidos',
  'Snacks y confites',
  'Café e infusiones',
  'Condimentos y salsas',
  'Desechables y envases',
  'Limpieza',
  'Otros',
];
export const TIPOS_MOVIMIENTO = ['Ingreso de mercadería', 'Devolución de cliente'];
// Categorías que NO requieren fecha de vencimiento
export const CATEGORIAS_SIN_VENC = ['Limpieza', 'Desechables y envases', 'Otros'];

// Unidad de medida por la que se puede llegar a vender el producto
export const UNIDADES_MEDIDA = [
  { value: 'unidad',      label: 'Unidad' },
  { value: 'litros',      label: 'Litros' },
  { value: 'kilogramos',  label: 'Kilogramos' },
];

// ─── Helpers ─────────────────────────────────────────────────────────────────

export function getStockStatus(stock, minimo) {
  if (stock === 0) return 'out';
  if (stock <= minimo) return 'low';
  return 'ok';
}

function formatNumeroConvertido(valor) {
  return Number(valor).toLocaleString('es-CL', { maximumFractionDigits: 2 });
}

// Muestra siempre en la unidad "de compra" (kg / L), nunca en la unidad
// base interna (g / ml) — así se lea 142 kg y no 142000 g.
export function formatStock(stock, unidadBase) {
  const num = Number(stock) || 0;
  if (unidadBase === 'g') return formatNumeroConvertido(num / 1000) + ' kg';
  if (unidadBase === 'ml') return formatNumeroConvertido(num / 1000) + ' lt';
  return num.toLocaleString('es-CL') + ' uds';
}

export function formatPrecio(precio, unidadBase) {
  const base = '$' + Number(precio).toLocaleString('es-CL');
  if (unidadBase === 'g') return base + ' / kg';
  if (unidadBase === 'ml') return base + ' / lt';
  return base;
}

// Texto de la unidad "de compra", para etiquetas de formulario dinámicas
// (ej. "Cantidad (kg)", "Stock mínimo (lt)").
export function etiquetaUnidadIngreso(unidadBase) {
  if (unidadBase === 'g') return 'kg';
  if (unidadBase === 'ml') return 'lt';
  return 'uds';
}

export function requiereFechaVenc(categoria) {
  return !CATEGORIAS_SIN_VENC.includes(categoria);
}

export function formatQtyHistorial(qty, unidad) {
  const sign = qty[0];
  const num = parseInt(qty.slice(1));
  if (unidad === 'g') {
    if (num >= 1000) return sign + (num / 1000).toFixed(2).replace(/\.?0+$/, '') + ' kg';
    return sign + num + ' g';
  }
  return qty + ' uds.';
}