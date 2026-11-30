import { normalizarEan13 } from './ean13';

// ─── Código granel ────────────────────────────────────────────────────────────
const REGEX_GRANEL = /^GR-\d{4,}$/;

export function esCodigoGranel(codigo) {
  return REGEX_GRANEL.test(String(codigo ?? '').trim().toUpperCase());
}

// ─── Normalización ────────────────────────────────────────────────────────────
export function normalizarCodigo(valor) {
  const crudo = String(valor ?? '').trim().toUpperCase().replace(/['´`’‘]/g, '-');
  if (/^G/.test(crudo)) {
    const limpio = crudo.replace(/[^GR\d-]/g, '');
    const m = limpio.match(/^GR-*(\d+)$/);
    return m ? `GR-${m[1]}` : limpio;
  }
  return crudo.replace(/\D/g, '');
}

// ─── Verificador GS1 ──────────────────────────────────────────────────────────
function verificadorGS1Valido(digitos) {
  const nums = digitos.split('').map(Number);
  const verificador = nums.pop();
  let suma = 0;
  for (let i = nums.length - 1, peso = 3; i >= 0; i--, peso = peso === 3 ? 1 : 3) suma += nums[i] * peso;
  return (10 - (suma % 10)) % 10 === verificador;
}

// ─── Validación ───────────────────────────────────────────────────────────────
export function validarCodigoBarra(codigo) {
  const c = String(codigo ?? '').trim();
  if (!c) return { valido: false, motivo: 'Ingresa o escanea un código de barras' };
  if (esCodigoGranel(c)) return { valido: true, granel: true };
  if (!/^\d+$/.test(c)) return { valido: false, motivo: 'El código solo puede contener números' };

  if (c.length === 13 || c.length === 12) {
    const r = normalizarEan13(c);
    return r.ok ? { valido: true, granel: false } : { valido: false, motivo: r.motivo };
  }
  if (c.length === 8 || c.length === 14) {
    return verificadorGS1Valido(c)
      ? { valido: true, granel: false }
      : { valido: false, motivo: 'El dígito verificador no coincide: revisa que el código esté bien escaneado o escrito' };
  }
  return { valido: false, motivo: `Un código de barras tiene 8, 12, 13 o 14 dígitos (ingresaste ${c.length})` };
}
