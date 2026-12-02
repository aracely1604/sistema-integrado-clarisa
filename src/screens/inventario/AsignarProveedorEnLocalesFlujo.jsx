import { useState } from 'react';
import { FiCheckCircle, FiX } from 'react-icons/fi';
import { useAuth, localesAsignados } from '../../controllers/AuthContext';
import { asignarProveedorExistenteALocal } from '../../controllers/ProveedorControl';
import { nombreProveedor } from '../../models/ProveedorModel';
import { LOCAL_LABELS, LOCALES_LIST, DIAS_SEMANA } from './inventarioData';

// ─── Estilos (mismo look que RegistroEnLocalesFlujo) ───
const CSS = `
.apl-overlay { position: fixed; inset: 0; z-index: 5000; display: flex; align-items: center; justify-content: center;
  padding: 20px; background: rgba(0, 0, 0, 0.5); }
.apl-card { width: 100%; max-height: calc(100vh - 40px); overflow-y: auto; box-sizing: border-box; padding: 22px;
  border-radius: 18px; background: var(--c-surface, #fff); color: var(--c-textPrimary, #1B1B1B);
  border: 1px solid var(--c-border, #E4E2DD); box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35); }
.apl-title { margin: 0; font-size: 18px; font-weight: 700; }
.apl-hint { margin: 4px 0 16px; font-size: 13px; color: var(--c-textSecondary, #7F8C8D); }
.apl-close { background: none; border: none; cursor: pointer; padding: 4px; color: var(--c-textSecondary, #7F8C8D); display: flex; }
.apl-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.apl-grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); }
.apl-local { padding: 16px; border-radius: 14px; border: 1.5px solid var(--c-border, #D5D2CB); background: var(--c-surface2, #F6F5F2); }
.apl-local-ok { border-color: #639922; }
.apl-local-title { margin: 0 0 12px; font-size: 15px; font-weight: 700; }
.apl-label { display: block; margin-bottom: 8px; font-size: 12.5px; font-weight: 600; color: var(--c-textSecondary, #5F6B6C); }
.apl-dias { display: flex; flex-wrap: wrap; gap: 7px; }
.apl-dia { padding: 8px 12px; font-size: 13px; font-weight: 600; border-radius: 999px; cursor: pointer;
  border: 1.5px solid var(--c-border, #D5D2CB); background: var(--c-surface, #fff); color: var(--c-textPrimary, #1B1B1B); }
.apl-dia-on { background: var(--c-btnBg, #1B1B1B); color: var(--c-btnText, #fff); border-color: var(--c-btnBg, #1B1B1B); }
.apl-dia:disabled { opacity: .6; cursor: not-allowed; }
.apl-error { margin: 8px 0 0; font-size: 12px; color: #E24B4A; }
.apl-actions { display: flex; gap: 10px; margin-top: 18px; }
.apl-btn { flex: 1; padding: 13px 16px; font-size: 14px; font-weight: 600; border-radius: 12px; cursor: pointer;
  border: 1.5px solid var(--c-border, #D5D2CB); background: var(--c-surface, #fff); color: var(--c-textPrimary, #1B1B1B); }
.apl-btn-primary { background: var(--c-btnBg, #1B1B1B); color: var(--c-btnText, #fff); border-color: var(--c-btnBg, #1B1B1B); }
.apl-btn:disabled { opacity: .5; cursor: not-allowed; }
.apl-chip { padding: 10px 16px; font-size: 14px; font-weight: 600; border-radius: 999px; cursor: pointer;
  border: 1.5px solid var(--c-border, #D5D2CB); background: var(--c-surface, #fff); color: var(--c-textPrimary, #1B1B1B); }
.apl-chip-on { background: var(--c-btnBg, #1B1B1B); color: var(--c-btnText, #fff); border-color: var(--c-btnBg, #1B1B1B); }
`;

const ESTADO_INICIAL = { dias: [], estado: 'pendiente', error: '' };

function listarLocales(locales) {
  const nombres = locales.map((l) => LOCAL_LABELS[l] ?? l);
  if (nombres.length <= 1) return nombres.join('');
  return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
}

// ─── Flujo: asignar un proveedor recién creado a los locales del usuario ───
export default function AsignarProveedorEnLocalesFlujo({ proveedor, onTerminar }) {
  const { usuario } = useAuth();
  const localesUsuario = localesAsignados(usuario?.localAsignado || usuario?.local);
  const localesDisponibles = LOCALES_LIST.filter((l) => localesUsuario.includes(l));
  const unSoloLocal = localesDisponibles.length === 1;

  // Con un solo local se salta la pregunta y se piden los días directamente.
  const [paso, setPaso] = useState(unSoloLocal ? 'formularios' : 'selector');
  const [elegidos, setElegidos] = useState(unSoloLocal ? [localesDisponibles[0]] : []);
  const [porLocal, setPorLocal] = useState({});
  const [guardando, setGuardando] = useState(false);

  if (!proveedor) return null;

  const datosLocal = (local) => porLocal[local] ?? ESTADO_INICIAL;
  const actualizarLocal = (local, cambios) =>
    setPorLocal((prev) => ({ ...prev, [local]: { ...(prev[local] ?? ESTADO_INICIAL), ...cambios } }));

  function alternarLocal(local) {
    setElegidos((prev) => (prev.includes(local) ? prev.filter((l) => l !== local) : [...prev, local]));
  }

  function alternarDia(local, idx) {
    const d = datosLocal(local);
    actualizarLocal(local, {
      dias: d.dias.includes(idx) ? d.dias.filter((x) => x !== idx) : [...d.dias, idx],
      error: '',
    });
  }

  async function guardarTodos() {
    // Cada local elegido necesita al menos un día de visita
    let invalido = false;
    elegidos.forEach((local) => {
      const d = datosLocal(local);
      if (d.estado !== 'ok' && d.dias.length === 0) {
        invalido = true;
        actualizarLocal(local, { error: 'Selecciona al menos un día de visita' });
      }
    });
    if (invalido) return;

    setGuardando(true);
    let fallo = false;
    for (const local of elegidos) {
      const d = datosLocal(local);
      if (d.estado === 'ok') continue;
      actualizarLocal(local, { estado: 'guardando', error: '' });
      try {
        await asignarProveedorExistenteALocal(local, proveedor.id, d.dias);
        actualizarLocal(local, { estado: 'ok' });
      } catch (err) {
        fallo = true;
        const primerError = err?.errores ? Object.values(err.errores).filter(Boolean)[0] : null;
        actualizarLocal(local, {
          estado: 'pendiente',
          error: primerError ?? 'No se pudo asignar en este local. Intenta nuevamente.',
        });
      }
    }
    setGuardando(false);
    if (!fallo) setPaso('listo');
  }

  const nombre = nombreProveedor(proveedor);
  const overlay = (children, ancho = 460) => (
    <div className="apl-overlay">
      <style>{CSS}</style>
      <div className="apl-card" style={{ maxWidth: ancho }} role="dialog" aria-modal="true">
        {children}
      </div>
    </div>
  );

  // ─── Sin locales asignados al usuario ───
  if (localesDisponibles.length === 0) {
    return overlay(
      <>
        <div style={{ textAlign: 'center', padding: '12px 0 8px' }}>
          <FiCheckCircle size={36} color="#639922" />
          <h2 className="apl-title" style={{ marginTop: 10 }}>Proveedor creado</h2>
          <p className="apl-hint">
            “{nombre}” quedó registrado, pero tu usuario no tiene locales asignados para agregarlo a una agenda.
          </p>
        </div>
        <div className="apl-actions">
          <button type="button" className="apl-btn apl-btn-primary" onClick={onTerminar} autoFocus>Aceptar</button>
        </div>
      </>
    );
  }

  // ─── Paso: elegir locales ───
  if (paso === 'selector') {
    return overlay(
      <>
        <div className="apl-row">
          <h2 className="apl-title">¿En qué locales lo asignas?</h2>
          <button type="button" className="apl-close" onClick={onTerminar} aria-label="Cerrar"><FiX size={20} /></button>
        </div>
        <p className="apl-hint">
          “{nombre}” ya fue creado. Elige los locales donde visitará y define sus días en cada uno. Si prefieres
          hacerlo después, usa “Proveedores” dentro de cada local.
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {localesDisponibles.map((local) => (
            <button
              key={local}
              type="button"
              onClick={() => alternarLocal(local)}
              className={`apl-chip ${elegidos.includes(local) ? 'apl-chip-on' : ''}`}
            >
              {LOCAL_LABELS[local]}
            </button>
          ))}
        </div>
        <div className="apl-actions">
          <button type="button" className="apl-btn" onClick={onTerminar}>Ahora no</button>
          <button
            type="button"
            className="apl-btn apl-btn-primary"
            disabled={elegidos.length === 0}
            onClick={() => setPaso('formularios')}
          >
            Continuar ({elegidos.length})
          </button>
        </div>
      </>
    );
  }

  // ─── Paso: confirmación ───
  if (paso === 'listo') {
    const atodos = elegidos.length === LOCALES_LIST.length;
    return overlay(
      <>
        <div style={{ textAlign: 'center', padding: '12px 0 8px' }}>
          <FiCheckCircle size={36} color="#639922" />
          <h2 className="apl-title" style={{ marginTop: 10 }}>
            {elegidos.length === 1 ? 'Asignado al local' : 'Asignado a los locales'}
          </h2>
          <p style={{ margin: '8px 0 0', fontSize: 14 }}>
            “{nombre}” se asignó {atodos ? 'a todos los locales' : `a ${listarLocales(elegidos)}`}.
          </p>
        </div>
        <div className="apl-actions">
          <button type="button" className="apl-btn apl-btn-primary" onClick={onTerminar} autoFocus>Aceptar</button>
        </div>
      </>
    );
  }

  // ─── Paso: días de visita por local ───
  return overlay(
    <>
      <div className="apl-row">
        <h2 className="apl-title">Asignar “{nombre}”</h2>
        <button type="button" className="apl-close" onClick={onTerminar} aria-label="Cerrar" disabled={guardando}>
          <FiX size={20} />
        </button>
      </div>
      <p className="apl-hint">
        {unSoloLocal
          ? 'El proveedor ya fue creado. Indica qué días visita tu local.'
          : 'Indica qué días visita cada local. Cada uno puede tener días distintos.'}
      </p>

      <div className="apl-grid">
        {elegidos.map((local) => {
          const d = datosLocal(local);
          const bloqueado = d.estado === 'ok' || guardando;
          return (
            <div key={local} className={`apl-local ${d.estado === 'ok' ? 'apl-local-ok' : ''}`}>
              <p className="apl-local-title">
                {LOCAL_LABELS[local]}
                {d.estado === 'ok' && <span style={{ color: '#3B6D11', fontWeight: 600 }}> · Asignado ✓</span>}
              </p>
              <span className="apl-label">Días de visita *</span>
              <div className="apl-dias">
                {DIAS_SEMANA.map(({ idx, label }) => (
                  <button
                    type="button"
                    key={idx}
                    disabled={bloqueado}
                    onClick={() => alternarDia(local, idx)}
                    className={`apl-dia ${d.dias.includes(idx) ? 'apl-dia-on' : ''}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {d.error && <p className="apl-error">{d.error}</p>}
            </div>
          );
        })}
      </div>

      <div className="apl-actions">
        <button type="button" className="apl-btn" onClick={onTerminar} disabled={guardando}>
          {unSoloLocal ? 'Ahora no' : 'Cancelar'}
        </button>
        <button type="button" className="apl-btn apl-btn-primary" onClick={guardarTodos} disabled={guardando}>
          {guardando ? 'Asignando...' : `Asignar a ${elegidos.length} ${elegidos.length === 1 ? 'local' : 'locales'}`}
        </button>
      </div>
    </>,
    elegidos.length > 1 ? 900 : 460
  );
}