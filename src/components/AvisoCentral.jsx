import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FiCheckCircle, FiAlertCircle, FiAlertTriangle, FiInfo } from 'react-icons/fi';
import { C } from '../theme/tema';

// ─── Aviso único del sistema ─────────────────────────────────────────────────
// Reemplaza TODOS los avisos (éxito al crear / registrar / modificar / asignar, errores, avisos
// automáticos): siempre es un cuadro centrado con un botón "Aceptar", en escritorio y en móvil.
const TIPOS = {
  exito: { Icono: FiCheckCircle,   color: C.exito,   titulo: 'Listo' },
  error: { Icono: FiAlertCircle,   color: C.peligro, titulo: 'No se pudo completar' },
  aviso: { Icono: FiAlertTriangle, color: C.aviso,   titulo: 'Atención' },
  info:  { Icono: FiInfo,          color: C.info,    titulo: 'Aviso' },
};

export default function AvisoCentral({ aviso, onAceptar }) {
  useEffect(() => {
    if (!aviso) return undefined;
    const alTeclear = (e) => { if (e.key === 'Escape' || e.key === 'Enter') onAceptar?.(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [aviso, onAceptar]);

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
        <button
          type="button"
          autoFocus
          onClick={onAceptar}
          style={{
            width: '100%', marginTop: 20, padding: '13px 16px', fontSize: 14, fontWeight: 600,
            borderRadius: 'var(--radio-boton)', cursor: 'pointer',
            border: 'none', background: C.boton, color: C.botonTexto, boxShadow: 'var(--sombra-boton-primario)',
          }}
        >
          Aceptar
        </button>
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