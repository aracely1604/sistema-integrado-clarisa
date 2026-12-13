import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FiCheckCircle, FiAlertCircle, FiAlertTriangle, FiInfo } from 'react-icons/fi';
import { C } from '../theme/tema';

// ─── Aviso único del sistema ─────────────────────────────────────────────────
// Avisos centrados del sistema, con acciones según el tipo de aviso.
const TIPOS = {
  exito: { Icono: FiCheckCircle,   color: C.exito,   titulo: 'Listo' },
  error: { Icono: FiAlertCircle,   color: C.peligro, titulo: 'No se pudo completar' },
  aviso: { Icono: FiAlertTriangle, color: C.aviso,   titulo: 'Atención' },
  info:  { Icono: FiInfo,          color: C.info,    titulo: 'Aviso' },
};

export default function AvisoCentral({ aviso, onAceptar, onCancelar = onAceptar }) {
  useEffect(() => {
    if (!aviso) return undefined;
    const alTeclear = (e) => {
      if (e.key === 'Escape') (aviso.esDecision ? onCancelar : onAceptar)?.();
      if (e.key === 'Enter') onAceptar?.();
    };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [aviso, onAceptar, onCancelar]);

  if (!aviso) return null;
  const { Icono, color, titulo: tituloBase } = TIPOS[aviso.tipo] ?? TIPOS.exito;
  const titulo = aviso.titulo ?? tituloBase;

  return createPortal(
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 10050, padding: 20,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'rgba(0, 0, 0, 0.5)',
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={titulo}
        style={{
          width: '100%', maxWidth: 400, boxSizing: 'border-box', padding: 24, textAlign: 'center',
          borderRadius: 'var(--radio-panel)', background: C.superficie, color: C.texto,
          border: `1px solid ${C.borde}`, boxShadow: 'var(--sombra-panel)',
        }}
      >
        <div
          style={{
            width: 52, height: 52, margin: '0 auto 12px', borderRadius: '50%',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: C.textoInverso, background: color,
          }}
        >
          <Icono size={26} />
        </div>
        <p style={{ margin: '0 0 6px', fontSize: 'var(--texto-titulo-tam)', fontWeight: 'var(--texto-titulo-peso)', color: C.textoTitulo }}>
          {titulo}
        </p>
        <p style={{ margin: 0, fontSize: 'var(--texto-cuerpo-tam)', lineHeight: 1.45, color: C.textoSubtitulo }}>
          {aviso.texto}
        </p>
        <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
          {aviso.esDecision && (
            <button
              type="button"
              onClick={onCancelar}
              style={{
                flex: 1, padding: '13px 16px', fontSize: 14, fontWeight: 700,
                borderRadius: 'var(--radio-boton)', cursor: 'pointer',
                border: 'none', background: C.peligro, color: C.textoInverso,
              }}
            >
              Cancelar
            </button>
          )}
          <button
            type="button"
            autoFocus={aviso.esDecision}
            onClick={onAceptar}
            style={{
              flex: 1, padding: '13px 16px', fontSize: 14, fontWeight: 700,
              borderRadius: 'var(--radio-boton)', cursor: 'pointer',
              border: 'none', background: aviso.esDecision ? C.boton : C.peligro,
              color: aviso.esDecision ? C.botonTexto : C.textoInverso,
              ...(aviso.esDecision ? { boxShadow: 'var(--sombra-boton-primario)' } : {}),
            }}
          >
            {aviso.esDecision ? 'Aceptar' : 'Cerrar'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ─── Estado del aviso ───
//   const { aviso, mostrar, cerrar } = useAviso();
//   mostrar('Producto registrado', 'exito', 'Listo');   <AvisoCentral aviso={aviso} onAceptar={cerrar} />
export function useAviso() {
  const [aviso, setAviso] = useState(null);
  const mostrar = useCallback((texto, tipo = 'exito', titulo) => setAviso({ texto, tipo, titulo }), []);
  const cerrar = useCallback(() => setAviso(null), []);
  return { aviso, mostrar, cerrar };
}
