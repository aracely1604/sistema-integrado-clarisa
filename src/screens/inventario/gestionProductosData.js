// ─── Conversión de unidades ───
export {
  unidadBaseDesdeUnidadMedida,
  convertirACantidadBase,
  convertirBaseAIngreso,
  convertirValorUnitarioABase,
  convertirValorUnitarioAIngreso,
} from '../../models/UnidadesMedidaModel';

// ─── Datos iniciales ───
export const PRODUCTOS_INICIALES = [];

export const HISTORIALES = {};

// ─── Categorías y tipos de movimiento ───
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
export const CATEGORIAS_SIN_VENC = ['Limpieza', 'Desechables y envases', 'Otros'];

// ─── Unidades de medida ───
export const UNIDADES_MEDIDA = [
  { value: 'unidad',      label: 'Unidad' },
  { value: 'litros',      label: 'Litros' },
  { value: 'kilogramos',  label: 'Kilogramos' },
];

// ─── Helpers ───
export function getStockStatus(stock, minimo) {
  if (stock === 0) return 'out';
  if (stock <= minimo) return 'low';
  return 'ok';
}

function formatNumeroConvertido(valor) {
  return Number(valor).toLocaleString('es-CL', { maximumFractionDigits: 2 });
}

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
