import { UNIDADES_CONTENIDO } from '../../models/UnidadesMedidaModel';

// ─── Clases según el sistema de estilos donde se use ───
const VARIANTES = {
  gp:  { grupo: 'gp-form-group', label: 'gp-form-label', input: 'gp-form-input', hint: 'gp-scan-sub', error: null },
  rel: { grupo: 'rel-field',    label: 'rel-label',     input: 'rel-input',     hint: 'rel-hint',    error: 'rel-error' },
  inv: { grupo: 'inv-modal-formgroup', label: 'inv-modal-formlabel', input: 'inv-modal-input', hint: 'inv-modal-hint-inline', error: 'inv-modal-errortext' },
};

// ─── Campo "Contenido de cada unidad" (productos por unidad usados en recetas) ───
export default function ContenidoPorUnidadInput({
  valor, unidad, onChange, error = '', disabled = false, variante = 'gp',
}) {
  const v = VARIANTES[variante] ?? VARIANTES.gp;
  return (
    <div className={v.grupo}>
      <label className={v.label}>Contenido de cada unidad (opcional)</label>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          className={v.input}
          style={{ flex: 1, minWidth: 0, ...(error ? { borderColor: 'var(--color-peligro)' } : null) }}
          type="text"
          inputMode="decimal"
          disabled={disabled}
          value={valor}
          placeholder="Ej: 1"
          onChange={(e) => onChange({ valor: e.target.value.replace(/[^\d.,]/g, ''), unidad })}
        />
        <select
          className={v.input}
          style={{ width: 84, flexShrink: 0 }}
          disabled={disabled}
          value={unidad}
          onChange={(e) => onChange({ valor, unidad: e.target.value })}
          aria-label="Unidad del contenido"
        >
          {UNIDADES_CONTENIDO.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
        </select>
      </div>
      <p className={v.hint} style={{ margin: '6px 0 0', fontSize: 12, display: 'block' }}>
        Si cada unidad trae una cantidad fija, indícala: la receta la descontará del stock en todos los locales.
        Ej.: bolsa de 1 kg → 1 kg · botella de 500 ml → 500 ml · bandeja de 30 huevos → 30 ud.
        Déjalo vacío si la receta usa este producto por unidad entera.
      </p>
      {error && (
        <p className={v.error ?? undefined} style={v.error ? undefined : { color: 'var(--color-peligro)', fontSize: 12, margin: '6px 0 0' }}>
          {error}
        </p>
      )}
    </div>
  );
}