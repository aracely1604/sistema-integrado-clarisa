// ─── Utilidades de fecha ──────────────────────────────────────────────────────
const pad = (n) => String(n).padStart(2, '0');

function aISO(fecha) {
  return `${fecha.getFullYear()}-${pad(fecha.getMonth() + 1)}-${pad(fecha.getDate())}`;
}

function dmyAISO(valor) {
  const texto = String(valor ?? '').trim();
  let m = texto.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  let dia, mes, anio;
  if (m) {
    [, dia, mes, anio] = m;
  } else if ((m = texto.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) {
    [, anio, mes, dia] = m;
  } else {
    return '';
  }
  const fecha = new Date(Number(anio), Number(mes) - 1, Number(dia));
  if (fecha.getDate() !== Number(dia) || fecha.getMonth() !== Number(mes) - 1) return '';
  return aISO(fecha);
}

function isoADMY(iso) {
  const m = String(iso ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

function isoAFecha(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a, m - 1, d);
}

// ─── Componente ───────────────────────────────────────────────────────────────
export default function CampoFechaVencimiento({
  value,
  onChange,
  className,
  style,
  id,
  disabled = false,
  error = '',
  maxAnios = 10,
}) {
  const hoy = new Date();
  const hoyInicio = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const min = aISO(hoyInicio);
  const max = aISO(new Date(hoyInicio.getFullYear() + maxAnios, hoyInicio.getMonth(), hoyInicio.getDate()));

  const iso = dmyAISO(value);
  const antesDeHoy = iso !== '' && iso < min;
  const muyLejos   = iso !== '' && iso > max;

  let resumen = '';
  if (iso && !antesDeHoy && !muyLejos) {
    const dias = Math.round((isoAFecha(iso) - hoyInicio) / 86400000);
    const larga = isoAFecha(iso).toLocaleDateString('es-CL', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    });
    resumen = `${larga} · ${dias === 0 ? 'vence hoy' : `en ${dias} ${dias === 1 ? 'día' : 'días'}`}`;
  }

  const mensaje = error
    || (antesDeHoy ? 'La fecha de vencimiento no puede ser anterior a hoy' : '')
    || (muyLejos ? `La fecha es demasiado lejana (máximo ${maxAnios} años)` : '');

  return (
    <div>
      <input
        id={id}
        type="date"
        className={className}
        style={style}
        value={iso}
        min={min}
        max={max}
        disabled={disabled}
        onChange={(e) => onChange(isoADMY(e.target.value))}
        onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* ya está abierto */ } }}
      />
      {mensaje ? (
        <p role="alert" style={{ color: '#E24B4A', fontSize: 12, margin: '4px 0 0' }}>{mensaje}</p>
      ) : resumen ? (
        <p style={{ fontSize: 12, margin: '4px 0 0', opacity: 0.75 }}>{resumen}</p>
      ) : null}
    </div>
  );
}
