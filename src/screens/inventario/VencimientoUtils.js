// ─── Constantes ───────────────────────────────────────────────────────────────
const DIA_MS = 24 * 60 * 60 * 1000;

// ─── Lectura de fechas ────────────────────────────────────────────────────────
export function parsearFechaVencimiento(valor) {
  if (!valor) return null;
  if (typeof valor.toDate === 'function') valor = valor.toDate();
  if (valor instanceof Date) {
    return Number.isNaN(valor.getTime())
      ? null
      : new Date(valor.getFullYear(), valor.getMonth(), valor.getDate());
  }
  const texto = String(valor).trim();

  let m = texto.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  let dia, mes, anio;
  if (m) {
    [, dia, mes, anio] = m;
  } else if ((m = texto.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) {
    [, anio, mes, dia] = m;
  } else {
    return null;
  }

  const fecha = new Date(Number(anio), Number(mes) - 1, Number(dia));
  if (fecha.getDate() !== Number(dia) || fecha.getMonth() !== Number(mes) - 1) return null;
  return fecha;
}

// ─── Días restantes ───────────────────────────────────────────────────────────
export function diasHastaVencimiento(fechaVencimiento) {
  const fin = parsearFechaVencimiento(fechaVencimiento);
  if (!fin) return null;
  const hoy = new Date();
  const inicioHoy = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  return Math.round((fin.getTime() - inicioHoy.getTime()) / DIA_MS);
}

// ─── Formato ──────────────────────────────────────────────────────────────────
export function formatFechaVencimiento(fechaVencimiento) {
  const fecha = parsearFechaVencimiento(fechaVencimiento);
  if (!fecha) return String(fechaVencimiento ?? 'fecha desconocida');
  return fecha.toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric' });
}
