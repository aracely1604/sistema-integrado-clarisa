
import { nombreProveedor } from './ProveedorModel';

// ─── Constantes ──────────────────────────────────────────────────────────────
const ORDEN_NIVEL = { out: 0, critical: 1, low: 2 };

// ─── Próxima visita ──────────────────────────────────────────────────────────
export function diasHastaProximaVisita(dias, hoyIdx) {
  if (!Array.isArray(dias) || dias.length === 0) return Infinity;
  return Math.min(...dias.map((d) => (((d - hoyIdx) % 7) + 7) % 7));
}

export function textoProximaVisita(diasHasta) {
  if (diasHasta === Infinity) return 'sin visita programada';
  if (diasHasta === 0) return 'hoy';
  if (diasHasta === 1) return 'mañana';
  return `en ${diasHasta} días`;
}

// ─── Cálculo de sugerencias ──────────────────────────────────────────────────
export function calcularSugerenciasCompra({ alertas, proveedores, hoyIdx }) {
  const activos = new Map((proveedores ?? []).filter((p) => p.activo !== false).map((p) => [p.id, p]));
  const porProducto = new Map();
  const porProveedor = new Map();
  const sinProveedor = [];

  const ordenadas = (alertas ?? [])
    .filter((a) => a.nivel in ORDEN_NIVEL)
    .sort((a, b) => (ORDEN_NIVEL[a.nivel] - ORDEN_NIVEL[b.nivel]) || a.nombre.localeCompare(b.nombre, 'es'));

  for (const alerta of ordenadas) {
    const faltante = Math.max(0, Math.round(((Number(alerta.min) || 0) - (Number(alerta.qty) || 0)) * 100) / 100);
    const producto = { ...alerta, faltante };

    const candidatos = (alerta.idsProveedores ?? [])
      .map((id) => activos.get(id))
      .filter(Boolean)
      .map((p) => ({
        id: p.id,
        etiqueta: nombreProveedor(p),
        diasHasta: diasHastaProximaVisita(p.dias, hoyIdx),
      }))
      .sort((a, b) => (a.diasHasta - b.diasHasta) || a.etiqueta.localeCompare(b.etiqueta, 'es'));

    porProducto.set(alerta.id, { proveedores: candidatos, mejor: candidatos[0] ?? null });

    if (candidatos.length === 0) {
      sinProveedor.push(producto);
      continue;
    }
    candidatos.forEach((c) => {
      const lista = porProveedor.get(c.id) ?? [];
      lista.push(producto);
      porProveedor.set(c.id, lista);
    });
  }

  return { porProducto, porProveedor, sinProveedor };
}