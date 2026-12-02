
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