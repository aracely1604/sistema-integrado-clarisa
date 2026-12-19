// ─── Reglas de costo y margen ────────────────────────────────────────────────
import { convertirValorUnitarioAIngreso, redondear } from './UnidadesMedidaModel';

// Bajo este porcentaje de margen, el reporte marca el producto como "Bajo margen"
export const MARGEN_BAJO_PCT = 20;

const formatoPesos = (valor) => `$${Math.round(valor).toLocaleString('es-CL')}`;

// El costo unitario de una reposición debe ser menor que el precio de venta (ambos por kg, lt o unidad).
// Devuelve el mensaje de error, o null si el costo es válido o el producto no se vende directamente.
export function errorCostoReposicion({ valorUnitario, precioVenta, unidadBase = 'uds', soloIngrediente = false }) {
  const precio = Number(precioVenta) || 0;
  if (soloIngrediente || precio <= 0) return null;

  const costo = redondear(convertirValorUnitarioAIngreso(valorUnitario, unidadBase), 4);
  if (costo < precio) return null;

  return `El costo unitario (${formatoPesos(costo)}) debe ser menor que el precio de venta (${formatoPesos(precio)}). `
    + 'Revisa la cantidad y el costo total, o actualiza el precio de venta.';
}

// Sin ingreso estimado no hay porcentaje: se considera bajo margen solo si el producto deja pérdida.
export function esMargenBajo({ margen, ganancia, incompleto = false }) {
  if (incompleto) return false;
  if (margen === null || margen === undefined) return ganancia < 0;
  return margen < MARGEN_BAJO_PCT;
}
