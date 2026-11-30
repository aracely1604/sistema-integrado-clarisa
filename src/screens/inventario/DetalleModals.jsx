import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import BarcodeScanner from '../../components/BarcodeScanner';
import { useTheme } from '../../context/ThemeContext';
import {
  FiX, FiAlertOctagon, FiClock, FiClipboard,
  FiCheckCircle, FiAlertTriangle, FiArrowDown, FiChevronLeft,
  FiChevronRight, FiUsers, FiUserPlus, FiPlusCircle, FiImage,
} from 'react-icons/fi';
import { Badge, LocalChip, ToggleSwitch } from './InventarioShared';
import { LOCAL_LABELS, LOCAL_COLORS, LOCALES_LIST, DIAS, DIAS_SEMANA, HOY_IDX } from './inventarioData';
import { getLevel, getPct, getVencLevel, formatearPrecio } from './inventarioHelpers';
import {
  crearProveedorGlobal, actualizarProveedorGlobal,
  obtenerProveedoresGlobalesDisponibles, asignarProveedorExistenteALocal,
  actualizarDiasProveedorLocal, cambiarEstadoProveedor,
  suscribirProveedoresPorLocal, suscribirProveedoresGlobales,
} from '../../controllers/ProveedorControl';
import { getInitials, nombreProveedor } from '../../models/ProveedorModel';
import {
  crearProductoGlobal, actualizarProductoGlobal, obtenerProductoPorCodigoBarra,
  suscribirProductosGlobales, validarNombreProducto, validarProducto,
} from '../../controllers/ProductoControl';
import {
  crearRecetaGlobal, actualizarRecetaGlobal, obtenerRecetasGlobales, existeNombreReceta,
} from '../../controllers/RecetaControl';
import {
  UNIDADES_MEDIDA_RECETA, crearIngredienteVacio, normalizarTexto,
  validarReceta, esRecetaValida,
} from '../../models/RecetaModel';
import { validarImagen, TAMANO_MAX_MB } from '../../controllers/ImagenControl';
import { CATEGORIAS, UNIDADES_MEDIDA, convertirBaseAIngreso } from './gestionProductosData';
import { useCategorias } from '../../controllers/useCategorias';
import { agregarCategoria, validarNombreCategoria, normalizarCategoria } from '../../controllers/CategoriaControl';
import { buscarProductoExterno, descargarImagenExterna, elegirCategoriaExterna } from '../../controllers/ProductoExternoControl';
import { esCodigoInterno, generarCodigoGranel } from '../../controllers/CodigoInternoControl'; // esCodigoInterno: códigos antiguos (EAN-13 que empiezan con 29)
import {
  normalizarCodigo, validarCodigoBarra, esCodigoGranel,
} from './codigoBarraUtils';
import RegistroEnLocalesFlujo from './RegistroEnLocalesFlujo';
import { cambiarOfertaActivaProductoLocal, registrarMermaPorVencimiento, obtenerProductoLocal } from '../../controllers/LocalProductoControl';
import { useAuth, localesAsignados } from '../../controllers/AuthContext';
import '../../css/DetalleModals.css';
import '../../css/GestionProductos.css'; // marco de pantalla completa (gp-overlay, gp-topbar...)

// ─── Mensaje de éxito reutilizable (banner verde con auto-ocultado) ─────────
function useMensajeExito(duracion = 4000) {
  const [mensaje, setMensaje] = useState('');
  const timerRef = useRef(null);

  const mostrar = useCallback((texto) => {
    clearTimeout(timerRef.current);
    setMensaje(texto);
    timerRef.current = setTimeout(() => setMensaje(''), duracion);
  }, [duracion]);

  const ocultar = useCallback(() => {
    clearTimeout(timerRef.current);
    setMensaje('');
  }, []);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  return [mensaje, mostrar, ocultar];
}

function MensajeExito({ texto }) {
  if (!texto) return null;
  return (
    <div
      role="status"
      style={{
        display: 'flex', alignItems: 'center', gap: 8,
        padding: '10px 12px', marginBottom: 14, borderRadius: 10,
        backgroundColor: '#EAF3DE', border: '1px solid #639922',
        color: '#3B6D11', fontSize: 13, fontWeight: 600,
      }}
    >
      <FiCheckCircle size={16} />
      <span>{texto}</span>
    </div>
  );
}

// ─── Selector de imagen reutilizable (productos y recetas) ─────────────────
// archivo:   File recién elegido (aún sin subir) → se muestra su vista previa.
// urlActual: imagen ya guardada en Storage (al editar) → se muestra si no hay archivo nuevo.
// onChange:  recibe el File elegido, o null al descartar la selección.
// La subida a Storage la hace el controller al guardar el formulario.
function SelectorImagen({ archivo, urlActual = '', onChange, error = '', disabled = false }) {
  const inputRef = useRef(null);
  const [preview, setPreview]       = useState('');
  const [errorLocal, setErrorLocal] = useState('');

  useEffect(() => {
    if (!archivo) { setPreview(''); return undefined; }
    const url = URL.createObjectURL(archivo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [archivo]);

  function handleSeleccion(e) {
    const file = e.target.files?.[0];
    e.target.value = ''; // permite volver a elegir el mismo archivo
    if (!file) return;
    const mensaje = validarImagen(file);
    if (mensaje) { setErrorLocal(mensaje); return; }
    setErrorLocal('');
    onChange(file);
  }

  const src = preview || urlActual;
  const mensajeError = errorLocal || error;

  return (
    <div>
      <div className="inv-modal-row" style={{ gap: 12 }}>
        <div
          style={{
            width: 72, height: 72, flexShrink: 0, borderRadius: 12, overflow: 'hidden',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            border: `1.5px ${src ? 'solid' : 'dashed'} ${mensajeError ? '#E24B4A' : 'var(--c-border, #E4E2DD)'}`,
            background: 'var(--c-surface2, transparent)',
            color: 'var(--c-textSecondary, #7F8C8D)',
          }}
        >
          {src
            ? <img src={src} alt="Vista previa" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            : <FiImage size={24} />}
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleSeleccion}
            style={{ display: 'none' }}
          />
          <div className="inv-modal-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="inv-modal-btn inv-modal-btn-secondary"
              style={{ padding: '6px 12px', fontSize: 12.5 }}
              disabled={disabled}
              onClick={() => inputRef.current?.click()}
            >
              {src ? 'Cambiar imagen' : 'Elegir imagen'}
            </button>
            {archivo && (
              <button
                type="button"
                className="inv-modal-btn inv-modal-btn-secondary"
                style={{ padding: '6px 12px', fontSize: 12.5 }}
                disabled={disabled}
                onClick={() => { setErrorLocal(''); onChange(null); }}
              >
                Quitar
              </button>
            )}
          </div>
          <p className="inv-modal-hint-inline" style={{ marginTop: 6, display: 'block' }}>
            JPG, PNG o WebP · máx. {TAMANO_MAX_MB} MB
          </p>
        </div>
      </div>
      {mensajeError && <p className="inv-modal-errortext">{mensajeError}</p>}
    </div>
  );
}

// ─── Modal detalle de stock ───────────────────────────────────────────────────
// `item.venc` (opcional): si el producto además está vencido o por vencer, es su ítem de
// vencimientos; con eso el modal agrega los avisos de reposición. `onVerVencimiento(venc)`
// lleva al detalle del vencimiento (donde se elimina el stock vencido).
export function ModalDetalleStock({ item, onClose, onVerVencimiento }) {
  if (!item) return null;
  const level      = getLevel(item);
  const pct        = getPct(item);
  const isCritical = ['critical', 'out'].includes(level);
  const barColor   = isCritical ? '#E24B4A' : level === 'low' ? '#BA7517' : '#639922';

  // Estado de vencimiento (si lo hay): vencido bloquea la reposición; por vencer solo recomienda.
  const venc      = item.venc ?? null;
  const vencido   = venc ? getVencLevel(venc.vence) === 'expired' : false;
  const porVencer = Boolean(venc) && !vencido;
  const cuando    = venc
    ? (venc.vence === 0 ? 'hoy' : `en ${venc.vence} ${venc.vence === 1 ? 'día' : 'días'}`)
    : '';
  const diasVencido = venc ? Math.abs(venc.vence) : 0;

  const mensajeStock = vencido
    ? (isCritical
        ? `Una vez eliminado el stock vencido, solicitar reposición urgente (mínimo: ${item.min} ${item.unit}).`
        : `Una vez eliminado el stock vencido, considerar un pedido (mínimo: ${item.min} ${item.unit}).`)
    : (isCritical
        ? `Solicitar reposición urgente. Faltan ${(item.min - item.qty).toFixed(1)} ${item.unit} para alcanzar el mínimo.`
        : `Considerar pedido pronto. Stock actual es ${pct}% del máximo.`);

  return (
    <div className="inv-modal-overlay" onClick={onClose}>
      <div className="inv-modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="inv-modal-handle" />
        <div className="inv-modal-row-between">
          <div>
            <h2 className="inv-modal-title">{item.nombre}</h2>
            <div style={{ marginTop: 4 }}><LocalChip local={item.local} /></div>
          </div>
          <button type="button" className="inv-modal-close" onClick={onClose} aria-label="Cerrar">
            <FiX size={20} />
          </button>
        </div>

        <div className="inv-modal-stats-row">
          {[
            { label: 'Stock actual', value: `${item.qty} ${item.unit}` },
            { label: 'Stock mínimo', value: `${item.min} ${item.unit}` },
            { label: 'Porcentaje',   value: `${pct}%` },
          ].map((stat, i) => (
            <div key={i} className="inv-modal-statbox">
              <span className="inv-modal-statlabel">{stat.label}</span>
              <span className="inv-modal-statvalue">{stat.value}</span>
            </div>
          ))}
        </div>

        <div style={{ marginBottom: 16 }}>
          <div className="inv-modal-row-between" style={{ marginBottom: 6 }}>
            <span className="inv-modal-label">Nivel de stock recomendable</span>
            <Badge
              label={level === 'out' ? 'Sin stock' : isCritical ? 'Crítico' : level === 'low' ? 'Stock bajo' : 'Normal'}
              level={isCritical ? 'critical' : level === 'low' ? 'low' : 'ok'}
            />
          </div>
          <div className="inv-modal-bigbar-bg">
            <div className="inv-modal-bigbar-fill" style={{ width: `${pct}%`, backgroundColor: barColor }} />
          </div>
          <div className="inv-modal-row-between" style={{ marginTop: 4 }}>
            <span className="inv-modal-barlabel">0 {item.unit}</span>
            <span className="inv-modal-barlabel">{item.max} {item.unit}</span>
          </div>
        </div>

        {vencido && (
          <div
            role="note"
            style={{
              background: '#FCEBEB', border: '1px solid #F5A6A6', color: '#791F1F',
              borderRadius: 12, padding: '12px 14px', marginBottom: 12,
            }}
          >
            <p className="inv-modal-infotitle" style={{ color: 'inherit' }}>Reposición no disponible</p>
            <p className="inv-modal-infotext" style={{ color: 'inherit' }}>
              Producto vencido (venció hace {diasVencido} {diasVencido === 1 ? 'día' : 'días'}): debes eliminar su stock antes de reponer.
            </p>
            {onVerVencimiento && (
              <button
                type="button"
                onClick={() => onVerVencimiento(venc)}
                style={{
                  marginTop: 8, padding: '8px 12px', borderRadius: 10, border: 'none', cursor: 'pointer',
                  background: '#E24B4A', color: '#fff', fontSize: 13, fontWeight: 600,
                }}
              >
                Ver vencimiento y eliminar stock
              </button>
            )}
          </div>
        )}

        <div className="inv-modal-infobox">
          <p className="inv-modal-infotitle">Recomendación</p>
          <ul className="inv-modal-infotext" style={{ margin: '6px 0 0', paddingLeft: 18, listStyle: 'disc' }}>
            {porVencer && (
              <li style={{ marginBottom: 4 }}>
                Este producto vence {cuando}. Al reponer, prioriza la venta de los productos pronto a vencer.
              </li>
            )}
            <li>{mensajeStock}</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

// ─── Piezas flotantes reutilizables (se pintan en <body>, sobre cualquier modal) ──
const ESTILO_BOTON = {
  base: {
    flex: 1, padding: '10px 14px', borderRadius: 10, fontSize: 14, fontWeight: 600,
    cursor: 'pointer', border: '1px solid transparent',
  },
  neutro:  { background: 'transparent', color: 'var(--c-textPrimary, #1a1a1a)', borderColor: 'rgba(128,128,128,.45)' },
  oferta:  { background: '#BA7517', color: '#fff' },
  peligro: { background: '#E24B4A', color: '#fff' },
};

function ConfirmacionFlotante({
  titulo, children, textoAceptar, textoRechazar = 'Rechazar',
  tono = 'oferta', procesando = false, error = '', onAceptar, onRechazar,
}) {
  return createPortal(
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 10000, padding: 16,
        background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
      onClick={(e) => { e.stopPropagation(); if (!procesando) onRechazar(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(420px, 100%)', maxHeight: '90vh', overflowY: 'auto', padding: 20, borderRadius: 16,
          background: 'var(--c-card, var(--c-surface, #fff))', color: 'var(--c-textPrimary, #1a1a1a)',
          boxShadow: '0 12px 40px rgba(0,0,0,.3)',
        }}
      >
        <h3 className="inv-modal-title" style={{ marginBottom: 12 }}>{titulo}</h3>
        {children}
        {error && (
          <p style={{ color: '#E24B4A', fontSize: 13, margin: '12px 0 0' }}>{error}</p>
        )}
        <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
          <button
            type="button"
            disabled={procesando}
            onClick={onRechazar}
            style={{ ...ESTILO_BOTON.base, ...ESTILO_BOTON.neutro }}
          >
            {textoRechazar}
          </button>
          <button
            type="button"
            disabled={procesando}
            onClick={onAceptar}
            style={{ ...ESTILO_BOTON.base, ...ESTILO_BOTON[tono], opacity: procesando ? 0.6 : 1 }}
          >
            {procesando ? 'Procesando…' : textoAceptar}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function FilasResumen({ filas }) {
  return (
    <div className="inv-modal-infotable">
      {filas.map((fila, i) => (
        <div key={i} className="inv-modal-inforow">
          <span className="inv-modal-infokey">{fila.k}</span>
          <span className="inv-modal-infoval">{fila.v}</span>
        </div>
      ))}
    </div>
  );
}

/** Avisos verdes arriba a la derecha (se ocultan solos; vienen de useInventarioAlertas). */
export function AvisosFlotantes({ avisos, onDescartar }) {
  if (!avisos?.length) return null;
  return createPortal(
    <div style={{
      position: 'fixed', top: 16, right: 16, zIndex: 10001, display: 'flex',
      flexDirection: 'column', gap: 8, width: 'min(380px, calc(100vw - 32px))',
    }}>
      {avisos.map((a) => (
        <div
          key={a.id}
          role="status"
          style={{
            display: 'flex', alignItems: 'flex-start', gap: 10, padding: '12px 14px', borderRadius: 12,
            background: '#EAF3DE', border: '1px solid #B8DFA0', color: '#27500A',
            boxShadow: '0 6px 20px rgba(0,0,0,.18)',
          }}
        >
          <FiCheckCircle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
          <span style={{ flex: 1, fontSize: 13, lineHeight: 1.4 }}>{a.texto}</span>
          <button
            type="button"
            onClick={() => onDescartar(a.id)}
            aria-label="Cerrar aviso"
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: 0 }}
          >
            <FiX size={16} />
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}

// ─── Modal detalle de vencimiento ────────────────────────────────────────────
// Niveles (ver getVencLevel):
//  · warning  → permite ACTIVAR la oferta a mano, con confirmación.
//  · critical → la oferta ya se activó sola (useInventarioAlertas); se avisa.
//  · expired  → "Venció hace X días" + opción de eliminar el stock (merma).
const textoDias = (n) => `${n} ${n === 1 ? 'día' : 'días'}`;

export function ModalDetalleVencimiento({ item, onClose, onAviso }) {
  const [confirmando, setConfirmando] = useState(null); // 'oferta' | 'merma' | null
  const [procesando, setProcesando]   = useState(false);
  const [error, setError]             = useState('');

  // Al abrir otro producto, se limpia cualquier diálogo o error del anterior.
  const idItem = item?.id;
  useEffect(() => {
    setConfirmando(null);
    setProcesando(false);
    setError('');
  }, [idItem]);

  if (!item) return null;

  const level      = getVencLevel(item.vence);
  const vencido    = level === 'expired';
  const isCritical = level === 'critical';
  const diasPasados = Math.abs(item.vence);

  const tieneOferta = item.oferta > 0;
  const descuento = tieneOferta && item.precioVenta > 0
    ? Math.round((1 - item.oferta / item.precioVenta) * 100)
    : 0;
  const valorTotalMerma = item.precioVenta * item.qty;

  const boxColors = vencido || isCritical
    ? { bg: '#FCEBEB', border: '#F5A6A6', text: '#791F1F' }
    : { bg: '#FAEEDA', border: '#FAC775', text: '#633806' };
  const Icon = vencido || isCritical ? FiAlertOctagon : FiClock;

  const mensaje = vencido
    ? `Venció hace ${textoDias(diasPasados)}. Retirar del inventario.`
    : item.vence === 0
    ? 'Vence hoy. Revisar uso urgente o retirar del inventario.'
    : isCritical
    ? `Vence en ${textoDias(item.vence)}. Revisar uso urgente.`
    : `Vence en ${textoDias(item.vence)}. Priorizar su uso.`;

  const cerrarDialogo = () => { setConfirmando(null); setError(''); };

  const aceptarOferta = async () => {
    setProcesando(true);
    setError('');
    try {
      await cambiarOfertaActivaProductoLocal(item.local, item.id, true);
      setConfirmando(null);
      onAviso?.(`Oferta activada: ${item.nombre} ahora se vende a ${formatearPrecio(item.oferta)} (antes ${formatearPrecio(item.precioVenta)}).`);
    } catch (e) {
      setError(e?.errores?.general ?? e?.message ?? 'No se pudo activar la oferta.');
    } finally {
      setProcesando(false);
    }
  };

  const aceptarMerma = async () => {
    setProcesando(true);
    setError('');
    try {
      await registrarMermaPorVencimiento(item.local, item.id, {
        fechaVencimiento: item.fechaVencimientoRaw,
        aUnidadPrecio: (cantidadBase) => convertirBaseAIngreso(cantidadBase, item.unidadBase),
      });
      setConfirmando(null);
      onAviso?.(`Merma registrada: se eliminó el stock vencido de ${item.nombre} (${item.qty} ${item.unitQty}).`);
      onClose();
    } catch (e) {
      setError(e?.errores?.general ?? e?.message ?? 'No se pudo eliminar el stock.');
    } finally {
      setProcesando(false);
    }
  };

  return (
    <div className="inv-modal-overlay" onClick={onClose}>
      <div className="inv-modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="inv-modal-handle" />
        <div className="inv-modal-row-between">
          <div>
            <h2 className="inv-modal-title">{item.nombre}</h2>
            <div style={{ marginTop: 4 }}><LocalChip local={item.local} /></div>
          </div>
          <button type="button" className="inv-modal-close" onClick={onClose} aria-label="Cerrar">
            <FiX size={20} />
          </button>
        </div>

        {[
          [
            vencido
              ? { label: 'Venció hace', value: textoDias(diasPasados) }
              : { label: 'Vence en',    value: item.vence === 0 ? 'Hoy' : textoDias(item.vence) },
            { label: 'Cantidad', value: `${item.qty} ${item.unitQty}` },
          ],
          [
            { label: 'Fecha de vencimiento',        value: item.fechaVencimiento },
            { label: 'Última fecha de reposición', value: item.fechaReposicion ?? item.lote },
          ],
        ].map((fila, f) => (
          <div key={f} className="inv-modal-stats-row" style={f > 0 ? { marginTop: 8 } : undefined}>
            {fila.map((stat, i) => (
              <div key={i} className="inv-modal-statbox">
                <span className="inv-modal-statlabel">{stat.label}</span>
                <span className="inv-modal-statvalue" style={{ fontSize: 13 }}>{stat.value}</span>
              </div>
            ))}
          </div>
        ))}

        <div className="inv-modal-warningbox" style={{ backgroundColor: boxColors.bg, borderColor: boxColors.border }}>
          <Icon size={18} color={boxColors.text} />
          <span style={{ color: boxColors.text }}>{mensaje}</span>
        </div>

        {/* ── Oferta (solo si aún no venció) ── */}
        {!vencido && item.ofertaActiva && (
          <div className="inv-modal-infobox" style={{ marginTop: 12 }}>
            <p className="inv-modal-infotitle">Oferta activa</p>
            <p className="inv-modal-infotext">
              {isCritical
                ? `El precio de venta se cambió automáticamente al precio de oferta: ${formatearPrecio(item.oferta)} (antes ${formatearPrecio(item.precioVenta)}).`
                : `Se está vendiendo al precio de oferta: ${formatearPrecio(item.oferta)} (antes ${formatearPrecio(item.precioVenta)}).`}
            </p>
          </div>
        )}

        {!vencido && !item.ofertaActiva && !tieneOferta && (
          <div className="inv-modal-infobox" style={{ marginTop: 12 }}>
            <p className="inv-modal-infotitle">Sin precio de oferta</p>
            <p className="inv-modal-infotext">
              Este producto no tiene precio de oferta definido en este local. Defínelo en la gestión del producto para poder ofertarlo.
            </p>
          </div>
        )}

        {!vencido && !item.ofertaActiva && tieneOferta && (
          <button
            type="button"
            onClick={() => setConfirmando('oferta')}
            style={{ ...ESTILO_BOTON.base, ...ESTILO_BOTON.oferta, width: '100%', marginTop: 12 }}
          >
            Activar oferta ({formatearPrecio(item.oferta)})
          </button>
        )}

        {/* ── Vencido: eliminar el stock ── */}
        {vencido && (
          <button
            type="button"
            onClick={() => setConfirmando('merma')}
            style={{ ...ESTILO_BOTON.base, ...ESTILO_BOTON.peligro, width: '100%', marginTop: 12 }}
          >
            Eliminar stock vencido
          </button>
        )}
      </div>

      {confirmando === 'oferta' && (
        <ConfirmacionFlotante
          titulo="Activar oferta"
          textoAceptar="Aceptar"
          textoRechazar="Rechazar"
          tono="oferta"
          procesando={procesando}
          error={error}
          onAceptar={aceptarOferta}
          onRechazar={cerrarDialogo}
        >
          <p className="inv-modal-infotext" style={{ marginBottom: 12 }}>
            Al activarla, el precio de venta de <strong>{item.nombre}</strong> en {LOCAL_LABELS[item.local] ?? item.local} pasará al precio de oferta.
          </p>
          <FilasResumen filas={[
            { k: 'Precio actual',    v: formatearPrecio(item.precioVenta) },
            { k: 'Precio de oferta', v: formatearPrecio(item.oferta) },
            ...(descuento > 0 ? [{ k: 'Descuento', v: `${descuento}%` }] : []),
          ]} />
        </ConfirmacionFlotante>
      )}

      {confirmando === 'merma' && (
        <ConfirmacionFlotante
          titulo="Eliminar stock vencido"
          textoAceptar="Eliminar stock"
          textoRechazar="Cancelar"
          tono="peligro"
          procesando={procesando}
          error={error}
          onAceptar={aceptarMerma}
          onRechazar={cerrarDialogo}
        >
          <p className="inv-modal-infotext" style={{ marginBottom: 12 }}>
            Se dará de baja todo el stock de <strong>{item.nombre}</strong> y quedará registrado como merma. Esta acción no se puede deshacer.
          </p>
          <FilasResumen filas={[
            { k: 'Stock a eliminar',   v: `${item.qty} ${item.unitQty}` },
            { k: 'Stock resultante',   v: `0 ${item.unitQty}` },
            { k: 'Valor unitario',     v: `${formatearPrecio(item.precioVenta)} / ${item.unitQty}` },
            { k: 'Valor total',        v: formatearPrecio(valorTotalMerma) },
            { k: 'Fecha de vencimiento', v: item.fechaVencimiento },
          ]} />
        </ConfirmacionFlotante>
      )}
    </div>
  );
}

// ─── Modal detalle de proveedor ──────────────────────────────────────────────
// `stockSugerido` (opcional): productos EN ALERTA DE STOCK del local activo que este proveedor ya ha
// repuesto, ya ordenados (sin stock → crítico → bajo), cada uno con `nivel` y `faltante`. Lo calcula
// la vista de inventario con datos reales. Si no se pasa, no se muestra la sección de sugerencia.
export function ModalDetalleProveedor({ proveedor, onClose, stockSugerido, localActivo }) {
  if (!proveedor) return null;
  const visitaHoy = proveedor.dias.includes(HOY_IDX);

  const mostrarSugerencia = stockSugerido !== undefined;
  const stockRecomendado = stockSugerido ?? [];

  return (
    <div className="inv-modal-overlay" onClick={onClose}>
      <div className="inv-modal-sheet inv-modal-sheet-tall" onClick={(e) => e.stopPropagation()}>
        <div className="inv-modal-handle" />
        <div className="inv-modal-row-between">
          <div className="inv-modal-row">
            <span className="inv-avatar-lg">{proveedor.initials}</span>
            <div style={{ marginLeft: 12 }}>
              <h2 className="inv-modal-title">{nombreProveedor(proveedor)}</h2>
            </div>
          </div>
          <button type="button" className="inv-modal-close" onClick={onClose} aria-label="Cerrar">
            <FiX size={20} />
          </button>
        </div>

        <div className="inv-modal-scroll">
          <div className="inv-modal-infotable">
            {[
              { k: 'Contacto',       v: proveedor.nombre },
              { k: 'Teléfono',       v: proveedor.telefono },
              { k: 'Días de visita', v: proveedor.dias.map(d => DIAS[d]).join(' · ') },
            ].map((row, i) => (
              <div key={i} className="inv-modal-inforow">
                <span className="inv-modal-infokey">{row.k}</span>
                <span className="inv-modal-infoval">{row.v}</span>
              </div>
            ))}
          </div>

          <p className="inv-modal-label" style={{ marginBottom: 7 }}>LOCALES ABASTECIDOS</p>
          <div className="inv-modal-row" style={{ gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
            {proveedor.locales.map(l => <LocalChip key={l} local={l} />)}
          </div>

          {visitaHoy && (
            <div className="inv-modal-warningbox" style={{ marginBottom: 16 }}>
              <FiClipboard size={18} color="#633806" />
              <span>Este proveedor visita hoy. Recuerda preparar el pedido.</span>
            </div>
          )}

          {mostrarSugerencia && (
          <>
          <p className="inv-modal-label" style={{ marginBottom: 4 }}>
            SUGERENCIA DE COMPRA · {stockRecomendado.length} PRODUCTO{stockRecomendado.length !== 1 ? 'S' : ''}
          </p>
          <p style={{ fontSize: 12, color: 'var(--c-textSecondary, #7F8C8D)', margin: '0 0 10px' }}>
            Productos con stock bajo{localActivo ? ` en ${LOCAL_LABELS[localActivo] ?? localActivo}` : ''} que este proveedor ya ha repuesto.
          </p>

          {stockRecomendado.length === 0 ? (
            <div className="inv-modal-recom-empty">
              <FiCheckCircle size={20} color="#639922" />
              <span>Ningún producto de este proveedor tiene stock bajo</span>
            </div>
          ) : (
            <div className="inv-modal-recom-list">
              {stockRecomendado.map(item => {
                const level       = item.nivel ?? getLevel(item);
                const isCritical  = ['critical', 'out'].includes(level);
                const accentColor = isCritical ? '#E24B4A' : '#BA7517';
                const bgColor     = isCritical ? '#FCEBEB' : '#FAEEDA';
                const faltante    = item.faltante ?? Math.max(0, item.min - item.qty);
                const badgeLabel  = level === 'out' ? 'Sin stock' : isCritical ? 'Crítico' : 'Stock bajo';
                return (
                  <div key={item.id} className="inv-modal-recom-card" style={{ borderLeftColor: accentColor }}>
                    <span className="inv-modal-recom-icon" style={{ backgroundColor: bgColor }}>
                      {isCritical ? <FiAlertTriangle size={14} color={accentColor} /> : <FiArrowDown size={14} color={accentColor} />}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="inv-modal-row-between" style={{ marginBottom: 2 }}>
                        <span className="inv-modal-recom-nombre">{item.nombre}</span>
                        <Badge label={badgeLabel} level={isCritical ? 'critical' : 'low'} />
                      </div>
                      <LocalChip local={item.local} />
                      <div className="inv-modal-row-between" style={{ marginTop: 6 }}>
                        <span className="inv-modal-recom-meta">
                          Stock: <b style={{ color: accentColor }}>{item.qty} {item.unit}</b>
                        </span>
                        {faltante > 0 && (
                          <span className="inv-modal-recom-sugerido" style={{ color: accentColor }}>
                            Pedir &ge; {faltante.toFixed(1)} {item.unit}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          </>
          )}
        </div>
      </div>
    </div>
  );
}
// ─── Modal gestión de proveedores (nodo global) ──────────────────────────────
// Vive en el nodo GLOBAL proveedor/{id}: nombre, empresa, teléfono. No sabe
// nada de locales, activo ni días de visita — eso se define después, al
// asignar el proveedor a un local puntual (ver ModalNuevoProveedor más abajo).
// Se abre desde el sidebar/drawer, fuera del contexto de un local.
//
// Tiene 2 pestañas:
//  - "Nuevo":  crea un proveedor en proveedor/{id}.
//  - "Editar": lista TODOS los proveedores del nodo global (en vivo) y
//              permite editar nombre/teléfono. La empresa no es editable.
export function ModalGestionProveedores({ visible, onClose }) {
  const FORM_INIT = { nombre: '', empresa: '', telefono: '' };

  const [tab, setTab] = useState('nuevo'); // 'nuevo' | 'editar'
  const [mensajeExito, mostrarExito, ocultarExito] = useMensajeExito();

  // ── Pestaña "Nuevo" ──
  const [form, setForm]           = useState(FORM_INIT);
  const [errors, setErrors]       = useState({});
  const [guardando, setGuardando] = useState(false);

  // ── Pestaña "Editar" ──
  const [listaGlobal, setListaGlobal]     = useState([]);
  const [proveedorEditId, setProveedorEditId] = useState(null);
  const [editForm, setEditForm]           = useState({ nombre: '', telefono: '' });
  const [editErrors, setEditErrors]       = useState({});
  const [editGuardando, setEditGuardando] = useState(false);

  // Se suscribe a TODOS los proveedores globales mientras el modal esté abierto.
  useEffect(() => {
    if (!visible) return undefined;
    const cancelar = suscribirProveedoresGlobales(setListaGlobal);
    return cancelar;
  }, [visible]);

  const proveedorSeleccionado = listaGlobal.find(p => p.id === proveedorEditId) ?? null;

  function limpiarNombre(valor) {
    return valor.replace(/[^A-Za-zÁÉÍÓÚÑÜáéíóúñü\s]/g, '');
  }

  function limpiarTelefonoInput(valor) {
    return valor.replace(/\D/g, '').slice(0, 9);
  }

  async function handleGuardarNuevo(e) {
    e.preventDefault();
    setErrors({});
    setGuardando(true);
    try {
      await crearProveedorGlobal(form);
      setForm(FORM_INIT);
      mostrarExito('Proveedor creado correctamente');
    } catch (err) {
      setErrors(err?.errores ?? { general: 'No se pudo guardar el proveedor. Intenta nuevamente.' });
    } finally {
      setGuardando(false);
    }
  }

  function handleSeleccionarProveedor(p) {
    setProveedorEditId(p.id);
    setEditForm({ nombre: p.nombre, telefono: p.telefono });
    setEditErrors({});
  }

  function handleVolverALista() {
    setProveedorEditId(null);
    setEditForm({ nombre: '', telefono: '' });
    setEditErrors({});
  }

  async function handleGuardarEdicion(e) {
    e.preventDefault();
    if (!proveedorEditId) return;
    setEditErrors({});
    setEditGuardando(true);
    try {
      await actualizarProveedorGlobal(proveedorEditId, editForm);
      handleVolverALista();
      mostrarExito('Proveedor actualizado correctamente');
    } catch (err) {
      setEditErrors(err?.errores ?? { general: 'No se pudieron guardar los cambios. Intenta nuevamente.' });
    } finally {
      setEditGuardando(false);
    }
  }

  function handleClose() {
    setTab('nuevo');
    setForm(FORM_INIT);
    setErrors({});
    ocultarExito();
    handleVolverALista();
    onClose();
  }

  function handleCambiarTab(nuevoTab) {
    setTab(nuevoTab);
    setErrors({});
    ocultarExito();
    handleVolverALista();
  }

  if (!visible) return null;

  return (
    <div className="inv-modal-overlay" onClick={handleClose}>
      <div className="inv-modal-sheet inv-modal-sheet-tall" onClick={(e) => e.stopPropagation()}>
        <div className="inv-modal-handle" />
        <div className="inv-modal-row-between" style={{ marginBottom: 6 }}>
          <h2 className="inv-modal-title">{tab === 'nuevo' ? 'Nuevo proveedor' : 'Proveedores registrados'}</h2>
          <button type="button" className="inv-modal-close" onClick={handleClose} aria-label="Cerrar">
            <FiX size={20} />
          </button>
        </div>

        <p className="inv-modal-hint-inline" style={{ marginBottom: 14, display: 'block' }}>
          Datos generales del proveedor. Para asignarlo a un local y definir sus días de visita, usa "Proveedores" dentro de cada local.
        </p>

        <MensajeExito texto={mensajeExito} />

        {/* Selector de pestaña */}
        <div className="inv-modal-row" style={{ gap: 8, marginBottom: 16 }}>
          <button
            type="button"
            onClick={() => handleCambiarTab('nuevo')}
            className="inv-modal-btn"
            style={{
              flex: 1,
              backgroundColor: tab === 'nuevo' ? 'var(--c-btnBg, #1B1B1B)' : 'transparent',
              color: tab === 'nuevo' ? 'var(--c-btnText, #fff)' : 'var(--c-textSecondary, #7F8C8D)',
              border: '1px solid var(--c-border, #E4E2DD)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            }}
          >
            <FiUserPlus size={14} /> Nuevo
          </button>
          <button
            type="button"
            onClick={() => handleCambiarTab('editar')}
            className="inv-modal-btn"
            style={{
              flex: 1,
              backgroundColor: tab === 'editar' ? 'var(--c-btnBg, #1B1B1B)' : 'transparent',
              color: tab === 'editar' ? 'var(--c-btnText, #fff)' : 'var(--c-textSecondary, #7F8C8D)',
              border: '1px solid var(--c-border, #E4E2DD)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            }}
          >
            <FiUsers size={14} /> Editar
          </button>
        </div>

        {/* ── Pestaña Nuevo ── */}
        {tab === 'nuevo' && (
          <form className="inv-modal-scroll" onSubmit={handleGuardarNuevo}>
            {errors.general && <p className="inv-modal-errortext" style={{ marginBottom: 10 }}>{errors.general}</p>}

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Nombre del contacto <span style={{ color: '#E24B4A' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={errors.nombre ? { borderColor: '#E24B4A' } : undefined}
                type="text"
                placeholder="Ej: Juan Pérez"
                value={form.nombre}
                onChange={(e) => setForm(prev => ({ ...prev, nombre: limpiarNombre(e.target.value) }))}
              />
              {errors.nombre && <p className="inv-modal-errortext">{errors.nombre}</p>}
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Empresa <span style={{ color: '#E24B4A' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={errors.empresa ? { borderColor: '#E24B4A' } : undefined}
                type="text"
                placeholder="Ej: Distribuidora Central SpA"
                value={form.empresa}
                onChange={(e) => setForm(prev => ({ ...prev, empresa: e.target.value }))}
              />
              {errors.empresa && <p className="inv-modal-errortext">{errors.empresa}</p>}
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Teléfono <span style={{ color: '#E24B4A' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={errors.telefono ? { borderColor: '#E24B4A' } : undefined}
                type="tel"
                inputMode="numeric"
                placeholder="912345678"
                value={form.telefono}
                onChange={(e) => setForm(prev => ({ ...prev, telefono: limpiarTelefonoInput(e.target.value) }))}
              />
              {errors.telefono && <p className="inv-modal-errortext">{errors.telefono}</p>}
            </div>

            <div className="inv-modal-row" style={{ gap: 10, marginTop: 6, marginBottom: 8 }}>
              <button type="button" className="inv-modal-btn inv-modal-btn-secondary" onClick={handleClose}>
                Cancelar
              </button>
              <button type="submit" className="inv-modal-btn inv-modal-btn-primary" disabled={guardando}>
                {guardando ? 'Guardando...' : 'Guardar proveedor'}
              </button>
            </div>
          </form>
        )}

        {/* ── Pestaña Editar: lista ── */}
        {tab === 'editar' && !proveedorSeleccionado && (
          <div className="inv-modal-scroll">
            {listaGlobal.length === 0 ? (
              <div className="inv-modal-recom-empty">
                <FiCheckCircle size={20} color="#639922" />
                <span>Aún no hay proveedores registrados</span>
              </div>
            ) : (
              <div className="inv-modal-recom-list">
                {listaGlobal.map(p => (
                  <button
                    type="button"
                    key={p.id}
                    onClick={() => handleSeleccionarProveedor(p)}
                    className="inv-modal-row-between"
                    style={{
                      width: '100%', textAlign: 'left', padding: '10px 12px',
                      border: '1px solid var(--c-border, #E4E2DD)', borderRadius: 10,
                      background: 'transparent', cursor: 'pointer', marginBottom: 8,
                    }}
                  >
                    <div className="inv-modal-row" style={{ gap: 10 }}>
                      <span className="inv-avatar-lg" style={{ width: 34, height: 34, fontSize: 13 }}>{getInitials(nombreProveedor(p))}</span>
                      <div>
                        <p style={{ margin: 0, fontWeight: 600, fontSize: 13.5 }}>{nombreProveedor(p)}</p>
                      </div>
                    </div>
                    <FiChevronRight size={16} color="var(--c-textSecondary, #7F8C8D)" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Pestaña Editar: formulario del proveedor seleccionado ── */}
        {tab === 'editar' && proveedorSeleccionado && (
          <form className="inv-modal-scroll" onSubmit={handleGuardarEdicion}>
            <button
              type="button"
              onClick={handleVolverALista}
              className="inv-modal-row"
              style={{ gap: 4, background: 'none', border: 'none', padding: 0, marginBottom: 12, cursor: 'pointer', color: 'var(--c-textSecondary, #7F8C8D)' }}
            >
              <FiChevronLeft size={16} /> Volver a la lista
            </button>

            {editErrors.general && <p className="inv-modal-errortext" style={{ marginBottom: 10 }}>{editErrors.general}</p>}

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">Empresa</label>
              <input className="inv-modal-input" type="text" value={proveedorSeleccionado.empresa} disabled />
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Nombre del contacto <span style={{ color: '#E24B4A' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={editErrors.nombre ? { borderColor: '#E24B4A' } : undefined}
                type="text"
                value={editForm.nombre}
                onChange={(e) => setEditForm(prev => ({ ...prev, nombre: limpiarNombre(e.target.value) }))}
              />
              {editErrors.nombre && <p className="inv-modal-errortext">{editErrors.nombre}</p>}
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Teléfono <span style={{ color: '#E24B4A' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={editErrors.telefono ? { borderColor: '#E24B4A' } : undefined}
                type="tel"
                inputMode="numeric"
                value={editForm.telefono}
                onChange={(e) => setEditForm(prev => ({ ...prev, telefono: limpiarTelefonoInput(e.target.value) }))}
              />
              {editErrors.telefono && <p className="inv-modal-errortext">{editErrors.telefono}</p>}
            </div>

            <div className="inv-modal-row" style={{ gap: 10, marginTop: 6, marginBottom: 8 }}>
              <button type="button" className="inv-modal-btn inv-modal-btn-secondary" onClick={handleVolverALista}>
                Cancelar
              </button>
              <button type="submit" className="inv-modal-btn inv-modal-btn-primary" disabled={editGuardando}>
                {editGuardando ? 'Guardando...' : 'Guardar cambios'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

// ─── Modal proveedores de un local (asignar existente + editar asignación) ──
// localFijo: el local desde el que se abrió el formulario (viene del sidebar).
// Ya NO crea proveedores nuevos ni edita nombre/empresa/telefono: esos datos
// viven en el nodo global y se gestionan desde ModalGestionProveedores (arriba).
// Acá solo se maneja la ASIGNACIÓN a este local puntual.
//
// Tiene 2 pestañas:
//  - "Asignar": elige un proveedor del nodo global que aún no esté asignado
//               a este local, y define sus días de visita.
//  - "Editar":  lista los proveedores YA asignados a este local (en vivo) y
//               permite editar solo días de visita y activar/desactivar.
//
// onGuardar (opcional): se sigue invocando después de asignar un proveedor,
// por compatibilidad con quien use este modal para refrescar su propio
// estado local; el guardado real en la BD ya ocurrió antes de llamarlo.
// `pantallaCompleta`: en vez de la hoja flotante, se muestra como pantalla completa con el mismo
// marco que "Gestión de productos" y "Gestión de recetas" (la usa la versión móvil).
export function ModalNuevoProveedor({ visible, onClose, onGuardar, localFijo, pantallaCompleta = false }) {
  const { colors } = useTheme();
  const [tab, setTab] = useState('asignar'); // 'asignar' | 'editar'

  // ── Pestaña "Asignar" ──
  const [disponibles, setDisponibles]           = useState([]);
  const [cargandoDisponibles, setCargandoDisponibles] = useState(false);
  const [proveedorAsignarId, setProveedorAsignarId]   = useState(null);
  const [diasAsignar, setDiasAsignar]           = useState([]);
  const [erroresAsignar, setErroresAsignar]     = useState({});
  const [guardandoAsignar, setGuardandoAsignar] = useState(false);

  // ── Pestaña "Editar" ──
  const [listaProveedores, setListaProveedores] = useState([]);
  const [proveedorEditId, setProveedorEditId]   = useState(null);
  const [editForm, setEditForm]     = useState({ dias: [] });
  const [editErrors, setEditErrors] = useState({});
  const [editGuardando, setEditGuardando] = useState(false);

  // Se suscribe a los proveedores YA asignados a este local mientras el modal
  // esté abierto, así la lista de "Editar" siempre refleja lo que hay en la BD.
  useEffect(() => {
    if (!visible || !localFijo) return undefined;
    const cancelar = suscribirProveedoresPorLocal(localFijo, setListaProveedores);
    return cancelar;
  }, [visible, localFijo]);

  // Carga (una vez, al entrar a la pestaña "Asignar") los proveedores
  // globales que todavía no están asignados a este local.
  useEffect(() => {
    if (!visible || !localFijo || tab !== 'asignar' || proveedorAsignarId) return undefined;
    let cancelado = false;
    setCargandoDisponibles(true);
    obtenerProveedoresGlobalesDisponibles(localFijo)
      .then(lista => { if (!cancelado) setDisponibles(lista); })
      .finally(() => { if (!cancelado) setCargandoDisponibles(false); });
    return () => { cancelado = true; };
  }, [visible, localFijo, tab, proveedorAsignarId]);

  const proveedorSeleccionado = listaProveedores.find(p => p.id === proveedorEditId) ?? null;
  const proveedorParaAsignar  = disponibles.find(p => p.id === proveedorAsignarId) ?? null;

  function toggleDiaAsignar(idx) {
    setDiasAsignar(d => (d.includes(idx) ? d.filter(x => x !== idx) : [...d, idx]));
  }

  function toggleDiaEdicion(idx) {
    setEditForm(f => {
      const yaEstaba = f.dias.includes(idx);
      if (yaEstaba && f.dias.length === 1) {
        setEditErrors(prev => ({ ...prev, dias: 'Debe quedar al menos un día seleccionado' }));
        return f;
      }
      setEditErrors(prev => {
        const { dias, ...resto } = prev;
        return resto;
      });
      return { ...f, dias: yaEstaba ? f.dias.filter(d => d !== idx) : [...f.dias, idx] };
    });
  }

  function handleElegirParaAsignar(p) {
    setProveedorAsignarId(p.id);
    setDiasAsignar([]);
    setErroresAsignar({});
  }

  function handleVolverADisponibles() {
    setProveedorAsignarId(null);
    setDiasAsignar([]);
    setErroresAsignar({});
  }

  async function handleGuardarAsignacion(e) {
    e.preventDefault();
    if (!proveedorAsignarId) return;
    if (diasAsignar.length === 0) {
      setErroresAsignar({ dias: 'Selecciona al menos un día de visita' });
      return;
    }
    setErroresAsignar({});
    setGuardandoAsignar(true);
    try {
      await asignarProveedorExistenteALocal(localFijo, proveedorAsignarId, diasAsignar);
      onGuardar?.({ id: proveedorAsignarId, locales: [localFijo], dias: diasAsignar, activo: true });
      setDisponibles(prev => prev.filter(p => p.id !== proveedorAsignarId));
      handleVolverADisponibles();
      onClose();
    } catch (err) {
      setErroresAsignar(err?.errores ?? { general: 'No se pudo asignar el proveedor. Intenta nuevamente.' });
    } finally {
      setGuardandoAsignar(false);
    }
  }

  function handleSeleccionarProveedor(p) {
    setProveedorEditId(p.id);
    setEditForm({ dias: [...p.dias] });
    setEditErrors({});
  }

  function handleVolverALista() {
    setProveedorEditId(null);
    setEditForm({ dias: [] });
    setEditErrors({});
  }

  async function handleGuardarEdicion(e) {
    e.preventDefault();
    if (!proveedorEditId) return;
    setEditErrors({});
    setEditGuardando(true);
    try {
      await actualizarDiasProveedorLocal(localFijo, proveedorEditId, editForm.dias);
      handleVolverALista();
    } catch (err) {
      setEditErrors(err?.errores ?? { general: 'No se pudieron guardar los cambios. Intenta nuevamente.' });
    } finally {
      setEditGuardando(false);
    }
  }

  async function handleToggleActivo(p) {
    try {
      await cambiarEstadoProveedor(localFijo, p.id, !p.activo);
    } catch {
      // Silencioso: la suscripción en vivo corrige la UI si la escritura falla.
    }
  }

  function handleClose() {
    setTab('asignar');
    handleVolverADisponibles();
    handleVolverALista();
    onClose();
  }

  function handleCambiarTab(nuevoTab) {
    setTab(nuevoTab);
    handleVolverADisponibles();
    handleVolverALista();
  }

  if (!visible) return null;

  const col = LOCAL_COLORS[localFijo] || { bg: '#F8F9FA', text: '#7F8C8D' };

  // Contenido compartido por las dos presentaciones (hoja flotante / pantalla completa).
  const cuerpo = (
    <>
        {/* Selector de pestaña */}
        <div className="inv-modal-row" style={{ gap: 8, marginBottom: 16 }}>
          <button
            type="button"
            onClick={() => handleCambiarTab('asignar')}
            className="inv-modal-btn"
            style={{
              flex: 1,
              backgroundColor: tab === 'asignar' ? 'var(--c-btnBg, #1B1B1B)' : 'transparent',
              color: tab === 'asignar' ? 'var(--c-btnText, #fff)' : 'var(--c-textSecondary, #7F8C8D)',
              border: '1px solid var(--c-border, #E4E2DD)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            }}
          >
            <FiUserPlus size={14} /> Asignar
          </button>
          <button
            type="button"
            onClick={() => handleCambiarTab('editar')}
            className="inv-modal-btn"
            style={{
              flex: 1,
              backgroundColor: tab === 'editar' ? 'var(--c-btnBg, #1B1B1B)' : 'transparent',
              color: tab === 'editar' ? 'var(--c-btnText, #fff)' : 'var(--c-textSecondary, #7F8C8D)',
              border: '1px solid var(--c-border, #E4E2DD)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            }}
          >
            <FiUsers size={14} /> Editar
          </button>
        </div>

        {/* ── Pestaña Asignar: elegir proveedor ── */}
        {tab === 'asignar' && !proveedorParaAsignar && (
          <div className="inv-modal-scroll">
            {cargandoDisponibles ? (
              <div className="inv-modal-recom-empty">
                <span>Cargando proveedores...</span>
              </div>
            ) : disponibles.length === 0 ? (
              <div className="inv-modal-recom-empty">
                <FiCheckCircle size={20} color="#639922" />
                <span>No hay proveedores disponibles para asignar. Créalos primero desde "Gestión de proveedores".</span>
              </div>
            ) : (
              <div className="inv-modal-recom-list">
                {disponibles.map(p => (
                  <button
                    type="button"
                    key={p.id}
                    onClick={() => handleElegirParaAsignar(p)}
                    className="inv-modal-row-between"
                    style={{
                      width: '100%', textAlign: 'left', padding: '10px 12px',
                      border: '1px solid var(--c-border, #E4E2DD)', borderRadius: 10,
                      background: 'transparent', cursor: 'pointer', marginBottom: 8,
                    }}
                  >
                    <div className="inv-modal-row" style={{ gap: 10 }}>
                      <span className="inv-avatar-lg" style={{ width: 34, height: 34, fontSize: 13 }}>{getInitials(nombreProveedor(p))}</span>
                      <div>
                        <p style={{ margin: 0, fontWeight: 600, fontSize: 13.5 }}>{nombreProveedor(p)}</p>
                      </div>
                    </div>
                    <FiChevronRight size={16} color="var(--c-textSecondary, #7F8C8D)" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Pestaña Asignar: días de visita del proveedor elegido ── */}
        {tab === 'asignar' && proveedorParaAsignar && (
          <form className="inv-modal-scroll" onSubmit={handleGuardarAsignacion}>
            <button
              type="button"
              onClick={handleVolverADisponibles}
              className="inv-modal-row"
              style={{ gap: 4, background: 'none', border: 'none', padding: 0, marginBottom: 12, cursor: 'pointer', color: 'var(--c-textSecondary, #7F8C8D)' }}
            >
              <FiChevronLeft size={16} /> Elegir otro proveedor
            </button>

            {erroresAsignar.general && <p className="inv-modal-errortext" style={{ marginBottom: 10 }}>{erroresAsignar.general}</p>}

            <div className="inv-modal-row" style={{ gap: 10, marginBottom: 14 }}>
              <span className="inv-avatar-lg">{getInitials(nombreProveedor(proveedorParaAsignar))}</span>
              <div>
                <p style={{ margin: 0, fontWeight: 600 }}>{nombreProveedor(proveedorParaAsignar)}</p>
              </div>
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Días de visita <span style={{ color: '#E24B4A' }}>*</span>
              </label>
              <div className="inv-modal-row" style={{ flexWrap: 'wrap', gap: 7 }}>
                {DIAS_SEMANA.map(({ idx, label }) => (
                  <button
                    type="button"
                    key={idx}
                    onClick={() => toggleDiaAsignar(idx)}
                    className={`inv-modal-dia-toggle ${diasAsignar.includes(idx) ? 'inv-modal-dia-toggle-active' : ''}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {erroresAsignar.dias && <p className="inv-modal-errortext">{erroresAsignar.dias}</p>}
            </div>

            <div className="inv-modal-row" style={{ gap: 10, marginTop: 6, marginBottom: 8 }}>
              <button type="button" className="inv-modal-btn inv-modal-btn-secondary" onClick={handleClose}>
                Cancelar
              </button>
              <button type="submit" className="inv-modal-btn inv-modal-btn-primary" disabled={guardandoAsignar}>
                {guardandoAsignar ? 'Guardando...' : 'Asignar proveedor'}
              </button>
            </div>
          </form>
        )}

        {/* ── Pestaña Editar: lista ── */}
        {tab === 'editar' && !proveedorSeleccionado && (
          <div className="inv-modal-scroll">
            {listaProveedores.length === 0 ? (
              <div className="inv-modal-recom-empty">
                <FiCheckCircle size={20} color="#639922" />
                <span>Aún no hay proveedores asignados a {LOCAL_LABELS[localFijo] ?? localFijo}</span>
              </div>
            ) : (
              <div className="inv-modal-recom-list">
                {listaProveedores.map(p => (
                  <button
                    type="button"
                    key={p.id}
                    onClick={() => handleSeleccionarProveedor(p)}
                    className="inv-modal-row-between"
                    style={{
                      width: '100%', textAlign: 'left', padding: '10px 12px',
                      border: '1px solid var(--c-border, #E4E2DD)', borderRadius: 10,
                      background: 'transparent', cursor: 'pointer', marginBottom: 8,
                    }}
                  >
                    <div className="inv-modal-row" style={{ gap: 10 }}>
                      <span className="inv-avatar-lg" style={{ width: 34, height: 34, fontSize: 13 }}>{p.initials}</span>
                      <div>
                        <p style={{ margin: 0, fontWeight: 600, fontSize: 13.5 }}>{nombreProveedor(p)}</p>
                      </div>
                    </div>
                    <div className="inv-modal-row" style={{ gap: 8 }}>
                      <Badge label={p.activo ? 'Activo' : 'Inactivo'} level={p.activo ? 'ok' : 'info'} />
                      <FiChevronRight size={16} color="var(--c-textSecondary, #7F8C8D)" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Pestaña Editar: formulario del proveedor seleccionado ── */}
        {tab === 'editar' && proveedorSeleccionado && (
          <form className="inv-modal-scroll" onSubmit={handleGuardarEdicion}>
            <button
              type="button"
              onClick={handleVolverALista}
              className="inv-modal-row"
              style={{ gap: 4, background: 'none', border: 'none', padding: 0, marginBottom: 12, cursor: 'pointer', color: 'var(--c-textSecondary, #7F8C8D)' }}
            >
              <FiChevronLeft size={16} /> Volver a la lista
            </button>

            {editErrors.general && <p className="inv-modal-errortext" style={{ marginBottom: 10 }}>{editErrors.general}</p>}

            <div className="inv-modal-row" style={{ gap: 10, marginBottom: 14 }}>
              <span className="inv-avatar-lg">{proveedorSeleccionado.initials}</span>
              <div>
                <p style={{ margin: 0, fontWeight: 600 }}>{nombreProveedor(proveedorSeleccionado)}</p>
                <p style={{ margin: 0, fontSize: 12.5, color: 'var(--c-textSecondary, #7F8C8D)' }}>
                  {proveedorSeleccionado.telefono}
                </p>
              </div>
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Días de visita <span style={{ color: '#E24B4A' }}>*</span>
              </label>
              <div className="inv-modal-row" style={{ flexWrap: 'wrap', gap: 7 }}>
                {DIAS_SEMANA.map(({ idx, label }) => (
                  <button
                    type="button"
                    key={idx}
                    onClick={() => toggleDiaEdicion(idx)}
                    className={`inv-modal-dia-toggle ${editForm.dias.includes(idx) ? 'inv-modal-dia-toggle-active' : ''}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {editErrors.dias && <p className="inv-modal-errortext">{editErrors.dias}</p>}
            </div>

            <div className="inv-modal-row-between" style={{ marginTop: 4, marginBottom: 14, padding: '10px 12px', border: '1px solid var(--c-border, #E4E2DD)', borderRadius: 10 }}>
              <div>
                <p style={{ margin: 0, fontWeight: 600, fontSize: 13.5 }}>
                  {proveedorSeleccionado.activo ? 'Proveedor activo' : 'Proveedor inactivo'}
                </p>
                <p style={{ margin: 0, fontSize: 12, color: 'var(--c-textSecondary, #7F8C8D)' }}>
                  {proveedorSeleccionado.activo ? 'Visible en agenda y listados' : 'Oculto de agenda y listados'}
                </p>
              </div>
              <ToggleSwitch value={proveedorSeleccionado.activo} onToggle={() => handleToggleActivo(proveedorSeleccionado)} />
            </div>

            <div className="inv-modal-row" style={{ gap: 10, marginTop: 6, marginBottom: 8 }}>
              <button type="button" className="inv-modal-btn inv-modal-btn-secondary" onClick={handleVolverALista}>
                Cancelar
              </button>
              <button type="submit" className="inv-modal-btn inv-modal-btn-primary" disabled={editGuardando}>
                {editGuardando ? 'Guardando...' : 'Guardar cambios'}
              </button>
            </div>
          </form>
        )}
    </>
  );

  // Pantalla completa: mismo marco (barra superior + botón ✕) que Gestión de productos / recetas.
  if (pantallaCompleta) {
    const themeVars = {
      '--gp-bg': colors.bg,
      '--gp-surface': colors.surface,
      '--gp-surface2': colors.surface2,
      '--gp-border': colors.border,
      '--gp-text-primary': colors.textPrimary,
      '--gp-text-secondary': colors.textSecondary,
      '--gp-placeholder': colors.placeholder,
      '--gp-btn-bg': colors.btnBg,
      '--gp-btn-text': colors.btnText,
      '--gp-accent-text': colors.accentText,
    };
    return (
      <div className="gp-overlay" style={themeVars}>
        <div className="gp-topbar">
          <div className="gp-topbar-row">
            <div>
              <p className="gp-topbar-title">{tab === 'asignar' ? 'Asignar proveedor' : 'Editar proveedor'}</p>
              <p className="gp-topbar-sub">{LOCAL_LABELS[localFijo] ?? localFijo} · Local asignado automáticamente</p>
            </div>
            <div className="gp-topbar-actions">
              <button className="gp-close-btn" onClick={handleClose} aria-label="Cerrar">✕</button>
            </div>
          </div>
        </div>
        <div
          style={{
            flex: 1, minHeight: 0, overflowY: 'auto',
            padding: '14px 16px calc(24px + env(safe-area-inset-bottom, 0px))',
          }}
        >
          {cuerpo}
        </div>
      </div>
    );
  }

  return (
    <div className="inv-modal-overlay" onClick={handleClose}>
      <div className="inv-modal-sheet inv-modal-sheet-tall" onClick={(e) => e.stopPropagation()}>
        <div className="inv-modal-handle" />
        <div className="inv-modal-row-between" style={{ marginBottom: 6 }}>
          <h2 className="inv-modal-title">{tab === 'asignar' ? 'Asignar proveedor' : 'Editar proveedor'}</h2>
          <button type="button" className="inv-modal-close" onClick={handleClose} aria-label="Cerrar">
            <FiX size={20} />
          </button>
        </div>

        <div className="inv-modal-row" style={{ marginBottom: 14, gap: 6 }}>
          <span className="inv-chip" style={{ backgroundColor: col.bg, color: col.text }}>
            {LOCAL_LABELS[localFijo] ?? localFijo}
          </span>
          <span className="inv-modal-hint-inline">Local asignado automáticamente</span>
        </div>

        {cuerpo}
      </div>
    </div>
  );
}

// ─── Modal: Registrar producto (nodo global) ────────────────────────────────
// Datos base del producto, compartidos por los 3 locales (comida rápida,
// cafetería y almacén): nombre, categoría, código de barras y unidad de
// medida. NO incluye estado activo/inactivo ni se asigna a ningún local
// automáticamente — eso se define después, al registrar el producto DENTRO
// de un local puntual (ver LocalProductoControl / GestionProductosForms).
//
// Tiene 2 pestañas (mismo diseño que ModalGestionProveedores):
//  - "Nuevo":  crea un producto (flujo en 2 pasos, ver abajo).
//  - "Editar": lista TODOS los productos globales (en vivo); al tocar uno se
//              despliega el formulario. Solo se editan nombre y categoría;
//              el código de barras y la unidad de medida quedan bloqueados.
//
// Flujo de la pestaña "Nuevo", en 2 pasos:
//  1) "codigo": se lee el código con la pistola (a integrar más adelante)
//     o se ingresa manualmente, y se verifica si ya existe en el nodo
//     global antes de seguir.
//  2) "formulario": si el código no existe, se completan los datos base
//     y se guarda el producto.
// ─── "Otra categoría": crea una categoría nueva (sin números) y la selecciona ──
function NuevaCategoria({ onCreada, disabled = false, sugerencia = null }) {
  const [abierto, setAbierto]     = useState(false);
  const [desdeSugerencia, setDesdeSugerencia] = useState(false);
  const [texto, setTexto]         = useState('');
  const [error, setError]         = useState('');
  const [guardando, setGuardando] = useState(false);

  // Si el escaneo trae una categoría que no existe en el sistema, se abre sola con el nombre escrito.
  useEffect(() => {
    if (!sugerencia?.texto) return;
    setTexto(sugerencia.texto.replace(/\p{N}/gu, ''));
    setError('');
    setDesdeSugerencia(true);
    setAbierto(true);
  }, [sugerencia]);

  function cerrar() {
    setDesdeSugerencia(false);
    setAbierto(false);
    setTexto('');
    setError('');
  }

  async function agregar() {
    const mensaje = validarNombreCategoria(texto);
    if (mensaje) { setError(mensaje); return; }
    setGuardando(true);
    try {
      const nombre = await agregarCategoria(texto, CATEGORIAS);
      onCreada(nombre);
      cerrar();
    } catch (err) {
      setError(err?.errores?.categoria ?? 'No se pudo guardar la categoría. Intenta nuevamente.');
    } finally {
      setGuardando(false);
    }
  }

  if (!abierto) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => setAbierto(true)}
        className="inv-modal-dia-toggle"
        style={{ marginTop: 8, borderStyle: 'dashed' }}
      >
        + Otra categoría
      </button>
    );
  }

  return (
    <div style={{ marginTop: 8 }}>
      {desdeSugerencia && (
        <p className="inv-modal-hint-inline" style={{ color: '#8A6D1D', display: 'block', marginBottom: 6 }}>
          La categoría «{sugerencia?.texto}» no existe en el sistema. Se sugiere crearla: revisa el nombre
          y presiona “Agregar”, o cancela y elige otra.
        </p>
      )}
      <div className="inv-modal-row" style={{ gap: 8 }}>
        <input
          className="inv-modal-input"
          style={{ flex: 1, ...(error ? { borderColor: '#E24B4A' } : null) }}
          type="text"
          autoFocus
          maxLength={40}
          placeholder="Nombre de la nueva categoría"
          value={texto}
          // No deja escribir números (ni pegarlos)
          onChange={(e) => { setTexto(e.target.value.replace(/\p{N}/gu, '')); setError(''); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); agregar(); }   // evita enviar el formulario
            if (e.key === 'Escape') { e.stopPropagation(); cerrar(); }
          }}
        />
        <button
          type="button"
          className="inv-modal-btn inv-modal-btn-primary"
          style={{ flex: '0 0 auto', padding: '0 14px' }}
          onClick={agregar}
          disabled={guardando}
        >
          {guardando ? 'Guardando...' : 'Agregar'}
        </button>
        <button
          type="button"
          className="inv-modal-btn inv-modal-btn-secondary"
          style={{ flex: '0 0 auto', padding: '0 14px' }}
          onClick={cerrar}
          disabled={guardando}
        >
          Cancelar
        </button>
      </div>
      {error && <p className="inv-modal-errortext">{error}</p>}
    </div>
  );
}

// onAbrirInventario({ local, accion: 'registrar', codigo }): lo usa el aviso de "código ya registrado"
// para llevar al inventario del local con el formulario de asignar producto abierto y el código escrito.
export function ModalRegistrarProductoGlobal({ visible, onClose, onGuardado, onAbrirInventario }) {
  const FORM_INIT = { nombre: '', categoria: '', codigoBarra: '', unidadMedida: '' };
  const categorias = useCategorias(CATEGORIAS);

  const [tab, setTab] = useState('nuevo'); // 'nuevo' | 'editar'
  const [mensajeExito, mostrarExito, ocultarExito] = useMensajeExito();

  const [paso, setPaso]                       = useState('codigo'); // 'codigo' | 'formulario'
  const [codigoInput, setCodigoInput]         = useState('');
  const [verificando, setVerificando]         = useState(false);
  const [modoGranel, setModoGranel]           = useState(false);  // producto a granel: el código GR-#### se asigna al guardar
  const [productoCreado, setProductoCreado]   = useState(null);   // dispara el flujo "creado → locales → formularios"
  const [categoriaPropuesta, setCategoriaPropuesta] = useState(null); // { texto, id } → abre "Otra categoría"
  const [imagenExterna, setImagenExterna]   = useState(null);          // File sugerido por Open Food Facts
  const consultaRef = useRef(0);                                         // descarta imágenes de consultas viejas
  const [errorCodigo, setErrorCodigo]         = useState('');
  const [productoExistente, setProductoExistente] = useState(null);
  // Estado del producto existente en cada local del usuario: { [local]: true (asignado) | false (sin asignar) }.
  // null = todavía cargando; {} = no se pudo consultar (se muestra solo el aviso, sin acciones).
  const [estadosLocales, setEstadosLocales] = useState(null);
  const estadosReqRef = useRef(0);
  // Resultado de la búsqueda externa: { tipo: 'encontrado'|'noEncontrado'|'error', fuente, faltantes: [...] }
  const [avisoBusqueda, setAvisoBusqueda] = useState(null);

  const [form, setForm]           = useState(FORM_INIT);
  const [errors, setErrors]       = useState({});
  const [guardando, setGuardando] = useState(false);

  // Locales sobre los que este usuario puede actuar: el administrador tiene los 3; el resto, los asignados
  // (cajero: uno; supervisor: uno o más).
  const { usuario } = useAuth();
  const localesUsuario = usuario?.rol === 'admin'
    ? LOCALES_LIST
    : LOCALES_LIST.filter((l) => localesAsignados(usuario?.localAsignado || usuario?.local).includes(l));

  // ── Pestaña "Editar" ──
  const [listaGlobal, setListaGlobal]         = useState([]);
  const [productoEditId, setProductoEditId]   = useState(null);
  const [editForm, setEditForm]               = useState({ nombre: '', categoria: CATEGORIAS[0] });
  const [editErrors, setEditErrors]           = useState({});
  const [editGuardando, setEditGuardando]     = useState(false);
  const [busquedaCodigo, setBusquedaCodigo]   = useState('');
  const codigoInputRef   = useRef(null);
  const busquedaInputRef = useRef(null);

  // Imágenes elegidas (File) todavía sin subir; se suben al guardar.
  const [imagenNueva, setImagenNueva] = useState(null);
  const [editImagen, setEditImagen]   = useState(null);

  // Se suscribe a TODOS los productos globales mientras el modal esté abierto.
  useEffect(() => {
    if (!visible) return undefined;
    const cancelar = suscribirProductosGlobales(setListaGlobal);
    return cancelar;
  }, [visible]);

  const productosOrdenados = [...listaGlobal].sort((a, b) =>
    (a.nombre ?? '').localeCompare(b.nombre ?? '', 'es')
  );
  const productosFiltrados = busquedaCodigo
    ? productosOrdenados.filter(p => (p.codigoBarra ?? '').includes(busquedaCodigo))
    : productosOrdenados;
  const productoSeleccionado = listaGlobal.find(p => p.id === productoEditId) ?? null;

  // Acepta dígitos (códigos comerciales) o el formato interno GR-#### (productos a granel)
  const limpiarCodigo = normalizarCodigo;

  function handleClose() {
    setTab('nuevo');
    setBusquedaCodigo('');
    ocultarExito();
    handleVolverALista();
    setPaso('codigo');
    setModoGranel(false);
    setProductoCreado(null);
    setCodigoInput('');
    setErrorCodigo('');
    setProductoExistente(null);
    setAvisoBusqueda(null);
    setCategoriaPropuesta(null);
    setImagenExterna(null);
    consultaRef.current += 1;
    setForm(FORM_INIT);
    setImagenNueva(null);
    setErrors({});
    onClose();
  }

  // Los botones "Escanear código de barras" solo dejan el foco en el campo de código;
  // la lectura real la hace <BarcodeScanner> (pistola tipo teclado, termina con Enter).
  function handleEscanearBusqueda() {
    busquedaInputRef.current?.focus();
  }

  function handleEscanear() {
    codigoInputRef.current?.focus();
  }

  // Lectura de la pistola según la pestaña/paso visible:
  //  · Registrar → paso "código": escribe el código y verifica automáticamente
  //  · Editar → lista: escribe el código en el filtro de búsqueda
  function handleScan(codigoLeido) {
    const codigo = limpiarCodigo(codigoLeido);
    if (!codigo) return;
    if (tab === 'nuevo' && paso === 'codigo') {
      setCodigoInput(codigo);
      verificarCodigo(codigo);
    } else if (tab === 'editar' && !productoSeleccionado) {
      setBusquedaCodigo(codigo);
    }
  }

  const escanerActivo = visible && !verificando && !productoCreado && (
    (tab === 'nuevo' && paso === 'codigo')
    || (tab === 'editar' && !productoSeleccionado && productosOrdenados.length > 0)
  );

  // Producto a granel / sin código de barras (kg, lt o unidad). Se salta la verificación y se va
  // directo al formulario; el código Code 128 "GR-0000" se asigna al guardar (así no se
  // gastan números si el usuario cancela).
  function handleRegistrarGranel() {
    setErrorCodigo('');
    setProductoExistente(null);
    setModoGranel(true);
    setForm({ ...FORM_INIT });
    setImagenNueva(null);
    setImagenExterna(null);
    setCategoriaPropuesta(null);
    setAvisoBusqueda({ tipo: 'granel', faltantes: [] });
    setPaso('formulario');
  }

  function handleVerificar(e) {
    e.preventDefault();
    verificarCodigo(codigoInput);
  }

  // Misma lógica que antes del botón "Verificar código", pero recibe el código
  // explícito (el estado aún no se actualizó cuando llega un escaneo).
  // ¿En cuáles de los locales del usuario ya está asignado este producto global?
  async function cargarEstadosLocales(existente) {
    const reqId = ++estadosReqRef.current;
    try {
      const pares = await Promise.all(
        localesUsuario.map(async (l) => [l, Boolean(await obtenerProductoLocal(l, existente.id))])
      );
      if (reqId === estadosReqRef.current) setEstadosLocales(Object.fromEntries(pares));
    } catch {
      if (reqId === estadosReqRef.current) setEstadosLocales({});
    }
  }

  // Cierra este modal y abre el inventario del local con el formulario pedido y el código ya escrito.
  function irAlInventario(local, accion) {
    const codigo = productoExistente?.codigoBarra ?? codigoInput;
    handleClose();
    onAbrirInventario?.({ local, accion, codigo });
  }

  async function verificarCodigo(valor) {
    const codigo = normalizarCodigo(valor);
    setErrorCodigo('');
    setProductoExistente(null);
    estadosReqRef.current += 1;
    setEstadosLocales(null);
    // 1) ¿Es un código válido? (formato y dígito verificador)
    const validacion = validarCodigoBarra(codigo);
    if (!validacion.valido) {
      setErrorCodigo(validacion.motivo);
      return;
    }
    setVerificando(true);
    try {
      // 2) ¿Ya existe?
      const existente = await obtenerProductoPorCodigoBarra(codigo);
      if (existente) {
        setProductoExistente(existente);
        await cargarEstadosLocales(existente);   // resumen por local (asignado / sin asignar)
        return;
      }
      // Los códigos GR-#### los asigna el sistema al registrar un producto a granel.
      if (validacion.granel) {
        setErrorCodigo('Los códigos GR-0000 los asigna el sistema. Usa “Registrar producto a granel” para crear uno nuevo.');
        return;
      }
      // 3) Válido y no existe → recién ahora se pasa al formulario.
      setModoGranel(false);
      // No está en el catálogo: se intenta autocompletar desde Open Food Facts.
      // Lo que no se encuentre queda en blanco, con un aviso, para ingresarlo a mano.
      const interno = esCodigoInterno(codigo);
      const { datos, fallo } = interno ? { datos: null, fallo: false } : await buscarProductoExterno(codigo);
      // Categoría: 1) igual a una existente en la BD, 2) mapeada a una existente,
      // 3) si no existe en el sistema, se propone crearla (se abre "Otra categoría" ya escrita).
      let categoriaElegida = '';
      let propuesta = null;
      if (datos) {
        const externas = datos.categoriasExternas ?? [];
        const igual = categorias.find((c) => externas.some((e) => normalizarCategoria(e) === normalizarCategoria(c)));
        if (igual) categoriaElegida = igual;
        else if (datos.categoria && categorias.includes(datos.categoria)) categoriaElegida = datos.categoria;
        else if (externas.length > 0) propuesta = { texto: elegirCategoriaExterna(externas), id: Date.now() };
      }
      const nuevoForm = {
        codigoBarra: codigo,
        nombre: datos?.nombre ?? '',
        categoria: categoriaElegida,
        unidadMedida: datos?.unidadMedida ?? '',
      };
      const faltantes = ['nombre', 'categoria', 'unidadMedida']
        .filter((campo) => !nuevoForm[campo] && !(campo === 'categoria' && propuesta));
      setForm(prev => ({ ...prev, ...nuevoForm }));
      // El nombre sugerido por Open Food Facts puede traer símbolos: se avisa para corregirlo
      const errorNombreSugerido = nuevoForm.nombre ? validarNombreProducto(nuevoForm.nombre) : '';
      setErrors(errorNombreSugerido ? { nombre: errorNombreSugerido } : {});
      setCategoriaPropuesta(propuesta);
      setImagenNueva(null);
      setImagenExterna(null);
      setAvisoBusqueda({
        tipo: interno ? 'interno' : (datos ? 'encontrado' : (fallo ? 'error' : 'noEncontrado')),
        fuente: datos?.fuente,
        faltantes,
      });
      // La foto se descarga en segundo plano: el formulario no espera por ella.
      const idConsulta = ++consultaRef.current;
      if (datos?.imagenUrl) {
        descargarImagenExterna(datos.imagenUrl).then((archivo) => {
          if (!archivo || idConsulta !== consultaRef.current || validarImagen(archivo)) return;
          setImagenExterna(archivo);
          setImagenNueva((actual) => actual ?? archivo);   // no pisa una imagen que el usuario ya eligió
        });
      }
      setPaso('formulario');
    } catch (err) {
      setErrorCodigo('No se pudo verificar el código. Intenta nuevamente.');
    } finally {
      setVerificando(false);
    }
  }

  function handleVolverACodigo() {
    setModoGranel(false);
    setPaso('codigo');
    setAvisoBusqueda(null);
    setCategoriaPropuesta(null);
    consultaRef.current += 1;
    setErrors({});
  }

  async function handleGuardar(e) {
    e.preventDefault();
    setErrors({});
    setGuardando(true);
    try {
      let datos = form;
      if (modoGranel) {
        // Se valida todo ANTES de pedir el código, para no gastar un número GR si hay errores
        validarProducto({ ...form, codigoBarra: 'GR-0000' });
        // Contador en Firestore (transacción): dos personas nunca reciben el mismo GR-####
        const codigo = await generarCodigoGranel();
        datos = { ...form, codigoBarra: codigo };
      }
      const creado = await crearProductoGlobal(datos, imagenNueva);
      // El flujo posterior necesita el id del producto: si el controller no lo devuelve, se busca por código
      const completo = creado?.id ? creado : await obtenerProductoPorCodigoBarra(datos.codigoBarra);
      onGuardado?.(completo);
      setProductoCreado({
        ...datos, ...(completo ?? {}),
        codigoBarra: datos.codigoBarra,
        esGranel: modoGranel || esCodigoGranel(datos.codigoBarra),
      });
      setForm(FORM_INIT);
      setImagenNueva(null);
      setCodigoInput('');
      setProductoExistente(null);
      setAvisoBusqueda(null);
      setCategoriaPropuesta(null);
      setImagenExterna(null);
      setModoGranel(false);
      setPaso('codigo');
    } catch (err) {
      setErrors(err?.errores ?? { general: err?.message ?? 'No se pudo guardar el producto. Intenta nuevamente.' });
    } finally {
      setGuardando(false);
    }
  }

  // ───────────────────────── Editar ─────────────────────────
  function handleSeleccionarProducto(p) {
    setProductoEditId(p.id);
    setEditForm({ nombre: p.nombre, categoria: p.categoria || CATEGORIAS[0] });
    setEditErrors({});
  }

  function handleVolverALista() {
    setProductoEditId(null);
    setEditImagen(null);
    setEditForm({ nombre: '', categoria: CATEGORIAS[0] });
    setEditErrors({});
  }

  async function handleGuardarEdicion(e) {
    e.preventDefault();
    if (!productoSeleccionado) return;
    setEditErrors({});
    setEditGuardando(true);
    try {
      // El controller valida el producto completo: se reenvían sin cambios
      // el código de barras y la unidad de medida (no editables).
      await actualizarProductoGlobal(productoSeleccionado.id, {
        nombre:       editForm.nombre,
        categoria:    editForm.categoria,
        codigoBarra:  productoSeleccionado.codigoBarra,
        unidadMedida: productoSeleccionado.unidadMedida,
      }, editImagen, productoSeleccionado.imagenPath);
      handleVolverALista();
      mostrarExito('Producto actualizado correctamente');
    } catch (err) {
      setEditErrors(err?.errores ?? { general: 'No se pudieron guardar los cambios. Intenta nuevamente.' });
    } finally {
      setEditGuardando(false);
    }
  }

  function handleCambiarTab(nuevoTab) {
    setTab(nuevoTab);
    setErrors({});
    setErrorCodigo('');
    setBusquedaCodigo('');
    ocultarExito();
    handleVolverALista();
  }

  const estiloTab = (activa) => ({
    flex: 1,
    backgroundColor: activa ? 'var(--c-btnBg, #1B1B1B)' : 'transparent',
    color: activa ? 'var(--c-btnText, #fff)' : 'var(--c-textSecondary, #7F8C8D)',
    border: '1px solid var(--c-border, #E4E2DD)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  });

  const etiquetaOpcional = (
    <span style={{ color: 'var(--c-textSecondary, #7F8C8D)', fontWeight: 400 }}> (opcional)</span>
  );

  if (!visible) return null;

  return (
    <>
    <div className="inv-modal-overlay" onClick={handleClose}>
      <BarcodeScanner onScan={handleScan} enabled={escanerActivo} minLength={6} bloquearEnter />
      <div className="inv-modal-sheet inv-modal-sheet-tall" onClick={(e) => e.stopPropagation()}>
        <div className="inv-modal-handle" />
        <div className="inv-modal-row-between" style={{ marginBottom: 6 }}>
          <h2 className="inv-modal-title">
            {tab === 'editar' ? 'Productos registrados' : (paso === 'codigo' ? 'Registrar producto' : 'Datos del producto')}
          </h2>
          <button type="button" className="inv-modal-close" onClick={handleClose} aria-label="Cerrar">
            <FiX size={20} />
          </button>
        </div>

        <p className="inv-modal-hint-inline" style={{ marginBottom: 14, display: 'block' }}>
          Datos base del producto, compartidos por los 3 locales (comida rápida, cafetería y almacén).
          El stock, precio y proveedor se gestionan por separado en cada local.
        </p>

        <MensajeExito texto={mensajeExito} />

        {/* Selector de pestaña */}
        <div className="inv-modal-row" style={{ gap: 8, marginBottom: 16 }}>
          <button type="button" onClick={() => handleCambiarTab('nuevo')} className="inv-modal-btn" style={estiloTab(tab === 'nuevo')}>
            <FiPlusCircle size={14} /> Nuevo
          </button>
          <button type="button" onClick={() => handleCambiarTab('editar')} className="inv-modal-btn" style={estiloTab(tab === 'editar')}>
            <FiClipboard size={14} /> Editar
          </button>
        </div>

        {/* ── Paso 1: verificar código de barras ── */}
        {tab === 'nuevo' && paso === 'codigo' && (
          <form className="inv-modal-scroll" onSubmit={handleVerificar}>
            <button
              type="button"
              onClick={handleEscanear}
              className="inv-modal-row"
              style={{
                width: '100%', gap: 10, justifyContent: 'center', padding: '16px 12px',
                border: '1.5px dashed var(--c-border, #E4E2DD)', borderRadius: 12,
                background: 'var(--c-surface2, transparent)', cursor: 'pointer', marginBottom: 8,
              }}
            >
              <FiClipboard size={18} />
              <span style={{ fontWeight: 600, fontSize: 13.5 }}>Escanear código de barras</span>
            </button>
            <p className="inv-modal-hint-inline" style={{ textAlign: 'center', marginBottom: 12, display: 'block' }}>
              Usa la pistola lectora o ingresa el código manualmente abajo
            </p>

            <p className="inv-modal-hint-inline" style={{ textAlign: 'center', marginBottom: 12, display: 'block', color: '#8A6D1D' }}>
              Productos a granel o sin código de barras (por kg, lt o unidad): se les asigna uno propio
              (Code 128, formato GR-0000) al guardarlos.
            </p>
            <button
              type="button"
              className="inv-modal-btn inv-modal-btn-secondary"
              style={{ width: '100%', marginBottom: 12 }}
              onClick={handleRegistrarGranel}
              disabled={verificando}
            >
              Registrar producto a granel
            </button>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Código de barras <span style={{ color: '#E24B4A' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={errorCodigo ? { borderColor: '#E24B4A' } : undefined}
                type="text"
                maxLength={16}
                placeholder="Ej: 7891234560012"
                ref={codigoInputRef}
                value={codigoInput}
                onChange={(e) => {
                  setCodigoInput(limpiarCodigo(e.target.value));
                  setErrorCodigo('');
                  setProductoExistente(null);
                }}
              />
              {errorCodigo && <p className="inv-modal-errortext">{errorCodigo}</p>}
            </div>

            {productoExistente && (
              <div
                style={{
                  display: 'flex', flexDirection: 'column', gap: 10, padding: '10px 12px',
                  border: '1px solid #F2C94C', background: 'rgba(242, 201, 76, 0.12)',
                  borderRadius: 10, marginBottom: 12,
                }}
              >
                <div className="inv-modal-row" style={{ gap: 10 }}>
                  <FiAlertTriangle size={16} color="#8A6D1D" />
                  <div>
                    <p style={{ margin: 0, fontWeight: 600, fontSize: 13 }}>Este código ya está registrado</p>
                    <p style={{ margin: 0, fontSize: 12, color: 'var(--c-textSecondary, #7F8C8D)' }}>
                      {productoExistente.nombre} · {productoExistente.categoria}
                    </p>
                    {productoExistente.codigoBarra !== codigoInput && (
                      <p style={{ margin: 0, fontSize: 12, color: 'var(--c-textSecondary, #7F8C8D)' }}>
                        Guardado con el código {productoExistente.codigoBarra}
                      </p>
                    )}
                  </div>
                </div>

                {onAbrirInventario && localesUsuario.length > 0 && estadosLocales === null && (
                  <p style={{ margin: 0, fontSize: 12, color: 'var(--c-textSecondary, #7F8C8D)' }}>
                    Revisando el estado en tus locales...
                  </p>
                )}

                {/* Un solo local (cajero, o supervisor con uno): estado en su local y, si falta, botón para asignarlo */}
                {onAbrirInventario && localesUsuario.length === 1 && estadosLocales
                  && localesUsuario[0] in estadosLocales && (() => {
                  const local = localesUsuario[0];
                  const asignado = estadosLocales[local];
                  return (
                    <>
                      <p style={{ margin: 0, fontSize: 12 }}>
                        {asignado
                          ? `Ya está registrado en ${LOCAL_LABELS[local] ?? local}.`
                          : `Ya existe en el catálogo, pero aún no está asignado a ${LOCAL_LABELS[local] ?? local}.`}
                      </p>
                      {!asignado && (
                        <button
                          type="button"
                          className="inv-modal-btn inv-modal-btn-primary"
                          onClick={() => irAlInventario(local, 'registrar')}
                        >
                          Asignar a mi local
                        </button>
                      )}
                    </>
                  );
                })()}

                {/* Varios locales (supervisor con más de uno, o administrador): estado por local y "Asignar" donde falte */}
                {onAbrirInventario && localesUsuario.length > 1 && estadosLocales
                  && Object.keys(estadosLocales).length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {localesUsuario.map((local) => {
                      const asignado = estadosLocales[local];
                      return (
                        <div
                          key={local}
                          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}
                        >
                          <div>
                            <p style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>{LOCAL_LABELS[local] ?? local}</p>
                            <p style={{ margin: 0, fontSize: 12, color: asignado ? '#3B6D11' : 'var(--c-textSecondary, #7F8C8D)' }}>
                              {asignado ? 'Asignado' : 'No asignado'}
                            </p>
                          </div>
                          {!asignado && (
                            <button
                              type="button"
                              className="inv-modal-btn inv-modal-btn-primary"
                              style={{ flex: '0 0 auto', padding: '0 14px' }}
                              onClick={() => irAlInventario(local, 'registrar')}
                            >
                              Asignar
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="inv-modal-row" style={{ gap: 10, marginTop: 6, marginBottom: 8 }}>
              <button type="button" className="inv-modal-btn inv-modal-btn-secondary" onClick={handleClose}>
                Cancelar
              </button>
              <button type="submit" className="inv-modal-btn inv-modal-btn-primary" disabled={verificando}>
                {verificando ? 'Verificando...' : 'Verificar código'}
              </button>
            </div>
          </form>
        )}

        {/* ── Paso 2: formulario de datos del producto ── */}
        {tab === 'nuevo' && paso === 'formulario' && (
          <form className="inv-modal-scroll" onSubmit={handleGuardar}>
            <button
              type="button"
              onClick={handleVolverACodigo}
              className="inv-modal-row"
              style={{ gap: 4, background: 'none', border: 'none', padding: 0, marginBottom: 12, cursor: 'pointer', color: 'var(--c-textSecondary, #7F8C8D)' }}
            >
              <FiChevronLeft size={16} /> Cambiar código
            </button>

            {avisoBusqueda && (
              <div
                className="inv-modal-row"
                style={{
                  gap: 10, padding: '10px 12px', borderRadius: 10, marginBottom: 12,
                  border: `1px solid ${['encontrado', 'granel'].includes(avisoBusqueda.tipo) ? '#639922' : '#F2C94C'}`,
                  background: ['encontrado', 'granel'].includes(avisoBusqueda.tipo) ? 'rgba(99, 153, 34, 0.10)' : 'rgba(242, 201, 76, 0.12)',
                }}
              >
                {['encontrado', 'granel'].includes(avisoBusqueda.tipo)
                  ? <FiCheckCircle size={16} color="#639922" />
                  : <FiAlertTriangle size={16} color="#8A6D1D" />}
                <p style={{ margin: 0, fontSize: 13 }}>
                  {avisoBusqueda.tipo === 'encontrado' && `Datos sugeridos desde ${avisoBusqueda.fuente}; la unidad de medida quedó en “Unidad”. `}
                  {avisoBusqueda.tipo === 'noEncontrado' && 'No se encontró información de este producto. Debes ingresar los datos manualmente. '}
                  {avisoBusqueda.tipo === 'granel' && 'Producto a granel: el código Code 128 (GR-0000) se asigna automáticamente al guardar. '}
                  {avisoBusqueda.tipo === 'interno' && 'Código interno, de uso exclusivo de los locales. Ingresa los datos del producto manualmente. '}
                  {avisoBusqueda.tipo === 'error' && 'No se pudo consultar la base de datos de productos. Debes ingresar los datos manualmente. '}
                  <strong>Revisa que los datos estén correctos antes de guardar el producto.</strong>
                </p>
              </div>
            )}

            {!modoGranel && (
              <div
                className="inv-modal-row"
                style={{
                  gap: 10, padding: '10px 12px', borderRadius: 10, marginBottom: 12,
                  border: '1px solid #639922', background: 'rgba(99, 153, 34, 0.10)',
                }}
              >
                <FiCheckCircle size={16} color="#639922" />
                <p style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>
                  Código válido y aún no registrado. Completa los datos del producto.
                </p>
              </div>
            )}

            {errors.general && <p className="inv-modal-errortext" style={{ marginBottom: 10 }}>{errors.general}</p>}

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">Código de barras</label>
              <input
                className="inv-modal-input"
                type="text"
                value={modoGranel ? '' : form.codigoBarra}
                placeholder={modoGranel ? 'GR-0000 (se asigna al guardar)' : ''}
                disabled
              />
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Nombre del producto <span style={{ color: '#E24B4A' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={errors.nombre ? { borderColor: '#E24B4A' } : undefined}
                type="text"
                placeholder="Ej: Coca Cola 2.5 lts"
                value={form.nombre}
                onChange={(e) => {
                  const valor = e.target.value;
                  setForm(prev => ({ ...prev, nombre: valor }));
                  setErrors(prev => ({ ...prev, nombre: valor.trim() ? (validarNombreProducto(valor) || undefined) : undefined }));
                }}
              />
              <p className="inv-modal-hint-inline" style={{ marginTop: 4, display: 'block' }}>
                Ingrese nombre del producto junto a su medida. Solo letras y números (ej: Coca Cola 2.5 lts)
              </p>
              {avisoBusqueda?.faltantes.includes('nombre') && !form.nombre.trim() && !errors.nombre && (
                <p className="inv-modal-hint-inline" style={{ color: '#8A6D1D', marginTop: 4, display: 'block' }}>
                  No se encontró el nombre del producto. Debe ingresarse manualmente.
                </p>
              )}
              {errors.nombre && <p className="inv-modal-errortext">{errors.nombre}</p>}
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Categoría <span style={{ color: '#E24B4A' }}>*</span>
              </label>
              <div className="inv-modal-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {categorias.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setForm(prev => ({ ...prev, categoria: cat }))}
                    className={`inv-modal-dia-toggle ${form.categoria === cat ? 'inv-modal-dia-toggle-active' : ''}`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <NuevaCategoria
                disabled={guardando}
                sugerencia={categoriaPropuesta}
                onCreada={(nombre) => { setForm(prev => ({ ...prev, categoria: nombre })); setCategoriaPropuesta(null); }}
              />
              {avisoBusqueda?.faltantes.includes('categoria') && !form.categoria && !errors.categoria && (
                <p className="inv-modal-hint-inline" style={{ color: '#8A6D1D', marginTop: 4, display: 'block' }}>
                  No se encontró la categoría. Debe seleccionarse manualmente (o crear una con “Otra categoría”).
                </p>
              )}
              {errors.categoria && <p className="inv-modal-errortext">{errors.categoria}</p>}
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Unidad de medida <span style={{ color: '#E24B4A' }}>*</span>
              </label>
              <p className="inv-modal-hint-inline" style={{ marginBottom: 6, display: 'block' }}>
                Cómo se vende este producto: por unidad, por litro o por kilo
              </p>
              {!modoGranel && (
                <p className="inv-modal-hint-inline" style={{ marginBottom: 6, display: 'block', color: '#8A6D1D' }}>
                  Los productos a granel (kg o lt) no traen código de barras: usa “Registrar producto a granel” en el paso anterior.
                </p>
              )}
              <div className="inv-modal-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {UNIDADES_MEDIDA
                  .map((u) => (
                  <button
                    key={u.value}
                    type="button"
                    onClick={() => setForm(prev => ({ ...prev, unidadMedida: u.value }))}
                    className={`inv-modal-dia-toggle ${form.unidadMedida === u.value ? 'inv-modal-dia-toggle-active' : ''}`}
                  >
                    {u.label}
                  </button>
                ))}
              </div>
              {avisoBusqueda?.faltantes.includes('unidadMedida') && !form.unidadMedida && !errors.unidadMedida && (
                <p className="inv-modal-hint-inline" style={{ color: '#8A6D1D', marginTop: 4, display: 'block' }}>
                  No se encontró la unidad de medida. Debe seleccionarse manualmente.
                </p>
              )}
              {errors.unidadMedida && <p className="inv-modal-errortext">{errors.unidadMedida}</p>}
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">Imagen del producto{etiquetaOpcional}</label>
              <SelectorImagen
                archivo={imagenNueva}
                onChange={setImagenNueva}
                error={errors.imagen}
                disabled={guardando}
              />
              {imagenNueva && imagenNueva === imagenExterna && (
                <p className="inv-modal-hint-inline" style={{ marginTop: 6, display: 'block', color: '#8A6D1D' }}>
                  Imagen sugerida por Open Food Facts. Revisa que corresponda al producto, puedes cambiarla o quitarla.
                </p>
              )}
            </div>

            <div className="inv-modal-row" style={{ gap: 10, marginTop: 6, marginBottom: 8 }}>
              <button type="button" className="inv-modal-btn inv-modal-btn-secondary" onClick={handleClose}>
                Cancelar
              </button>
              <button type="submit" className="inv-modal-btn inv-modal-btn-primary" disabled={guardando}>
                {guardando ? 'Guardando...' : 'Guardar producto'}
              </button>
            </div>
          </form>
        )}

        {/* ── Pestaña Editar: lista ── */}
        {tab === 'editar' && !productoSeleccionado && (
          <div className="inv-modal-scroll">
            {productosOrdenados.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleEscanearBusqueda}
                  className="inv-modal-row"
                  style={{
                    width: '100%', gap: 10, justifyContent: 'center', padding: '16px 12px',
                    border: '1.5px dashed var(--c-border, #E4E2DD)', borderRadius: 12,
                    background: 'var(--c-surface2, transparent)', cursor: 'pointer', marginBottom: 8,
                  }}
                >
                  <FiClipboard size={18} />
                  <span style={{ fontWeight: 600, fontSize: 13.5 }}>Escanear código de barras</span>
                </button>
                <p className="inv-modal-hint-inline" style={{ textAlign: 'center', marginBottom: 12, display: 'block' }}>
                  Usa la pistola lectora o ingresa el código manualmente abajo
                </p>

                <div className="inv-modal-formgroup" style={{ marginBottom: 12 }}>
                  <label className="inv-modal-formlabel">Código de barras</label>
                  <input
                    className="inv-modal-input"
                    type="text"
                    maxLength={16}
                    placeholder="Ej: 7891234560012"
                    ref={busquedaInputRef}
                    value={busquedaCodigo}
                    onChange={(e) => setBusquedaCodigo(limpiarCodigo(e.target.value))}
                  />
                </div>
              </>
            )}

            {productosOrdenados.length === 0 ? (
              <div className="inv-modal-recom-empty">
                <FiCheckCircle size={20} color="#639922" />
                <span>Aún no hay productos registrados</span>
              </div>
            ) : productosFiltrados.length === 0 ? (
              <div className="inv-modal-recom-empty">
                <FiAlertTriangle size={20} color="#8A6D1D" />
                <span>No hay productos con ese código de barras</span>
              </div>
            ) : (
              <div className="inv-modal-recom-list">
                {productosFiltrados.map(p => (
                  <button
                    type="button"
                    key={p.id}
                    onClick={() => handleSeleccionarProducto(p)}
                    className="inv-modal-row-between"
                    style={{
                      width: '100%', textAlign: 'left', padding: '10px 12px',
                      border: '1px solid var(--c-border, #E4E2DD)', borderRadius: 10,
                      background: 'transparent', cursor: 'pointer', marginBottom: 8,
                    }}
                  >
                    <div className="inv-modal-row" style={{ gap: 10 }}>
                      <span className="inv-avatar-lg" style={{ width: 34, height: 34, fontSize: 13 }}>{getInitials(p.nombre)}</span>
                      <div>
                        <p style={{ margin: 0, fontWeight: 600, fontSize: 13.5 }}>{p.nombre}</p>
                        <p style={{ margin: 0, fontSize: 12, color: 'var(--c-textSecondary, #7F8C8D)' }}>
                          {p.categoria} · {p.codigoBarra}
                        </p>
                      </div>
                    </div>
                    <FiChevronRight size={16} color="var(--c-textSecondary, #7F8C8D)" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Pestaña Editar: formulario del producto seleccionado ── */}
        {tab === 'editar' && productoSeleccionado && (
          <form className="inv-modal-scroll" onSubmit={handleGuardarEdicion}>
            <button
              type="button"
              onClick={handleVolverALista}
              className="inv-modal-row"
              style={{ gap: 4, background: 'none', border: 'none', padding: 0, marginBottom: 12, cursor: 'pointer', color: 'var(--c-textSecondary, #7F8C8D)' }}
            >
              <FiChevronLeft size={16} /> Volver a la lista
            </button>

            {editErrors.general && <p className="inv-modal-errortext" style={{ marginBottom: 10 }}>{editErrors.general}</p>}

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">Código de barras</label>
              <input className="inv-modal-input" type="text" value={productoSeleccionado.codigoBarra} disabled />
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Nombre del producto <span style={{ color: '#E24B4A' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={editErrors.nombre ? { borderColor: '#E24B4A' } : undefined}
                type="text"
                value={editForm.nombre}
                onChange={(e) => {
                  const valor = e.target.value;
                  setEditForm(prev => ({ ...prev, nombre: valor }));
                  setEditErrors(prev => ({ ...prev, nombre: valor.trim() ? (validarNombreProducto(valor) || undefined) : undefined }));
                }}
              />
              {editErrors.nombre && <p className="inv-modal-errortext">{editErrors.nombre}</p>}
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Categoría <span style={{ color: '#E24B4A' }}>*</span>
              </label>
              <div className="inv-modal-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {categorias.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setEditForm(prev => ({ ...prev, categoria: cat }))}
                    className={`inv-modal-dia-toggle ${editForm.categoria === cat ? 'inv-modal-dia-toggle-active' : ''}`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <NuevaCategoria
                disabled={editGuardando}
                onCreada={(nombre) => setEditForm(prev => ({ ...prev, categoria: nombre }))}
              />
              {editErrors.categoria && <p className="inv-modal-errortext">{editErrors.categoria}</p>}
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">Unidad de medida</label>
              <input
                className="inv-modal-input"
                type="text"
                value={UNIDADES_MEDIDA.find(u => u.value === productoSeleccionado.unidadMedida)?.label ?? productoSeleccionado.unidadMedida}
                disabled
              />
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">Imagen del producto{etiquetaOpcional}</label>
              <SelectorImagen
                archivo={editImagen}
                urlActual={productoSeleccionado.imagenUrl}
                onChange={setEditImagen}
                error={editErrors.imagen}
                disabled={editGuardando}
              />
            </div>

            <div className="inv-modal-row" style={{ gap: 10, marginTop: 6, marginBottom: 8 }}>
              <button type="button" className="inv-modal-btn inv-modal-btn-secondary" onClick={handleVolverALista}>
                Cancelar
              </button>
              <button type="submit" className="inv-modal-btn inv-modal-btn-primary" disabled={editGuardando}>
                {editGuardando ? 'Guardando...' : 'Actualizar producto'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>

    {/* Producto creado → selección de locales → un formulario por local */}
    {productoCreado && (
      <RegistroEnLocalesFlujo producto={productoCreado} onTerminar={() => setProductoCreado(null)} />
    )}
    </>
  );
}

// ─── Modal: Gestión de recetas globales (nodo global) ───────────────────────
// Plantilla única de ingredientes/cantidades, compartida por todo el sistema.
// NO almacena precio, estado ni productos de local: eso lo define después
// cada local por separado. Las cantidades acá son la fuente de verdad que
// se usará para descontar inventario automáticamente al vender.
//
// Tiene 2 pestañas (mismo diseño que ModalGestionProveedores):
//  - "Nueva":  crea una receta global.
//  - "Editar": lista las recetas registradas; al tocar una se despliega el
//              formulario de edición. Solo se pueden modificar el nombre de
//              la receta y, por ingrediente, la cantidad y la equivalencia.

// Solo dígitos y un único separador decimal (acepta coma o punto).
function limpiarCantidad(valor) {
  const soloNumeros = valor.replace(',', '.').replace(/[^0-9.]/g, '');
  const [entero, ...resto] = soloNumeros.split('.');
  return resto.length ? `${entero}.${resto.join('')}` : entero;
}

const EDIT_FORM_INIT = { nombre: '', ingredientes: [] };

export function ModalRecetaGlobal({ visible, onClose, onGuardado }) {
  const FORM_INIT = { nombre: '', ingredientes: [crearIngredienteVacio()] };

  const [tab, setTab] = useState('nuevo'); // 'nuevo' | 'editar'
  const [mensajeExito, mostrarExito, ocultarExito] = useMensajeExito();
  const [recetasExistentes, setRecetasExistentes] = useState([]);

  // ── Pestaña "Nueva" ──
  const [form, setForm]           = useState(FORM_INIT);
  const [errors, setErrors]       = useState({});
  const [guardando, setGuardando] = useState(false);
  const [confirmarCreacion, setConfirmarCreacion] = useState(false);

  // ── Pestaña "Editar" ──
  const [recetaEditId, setRecetaEditId]   = useState(null);
  const [editForm, setEditForm]           = useState(EDIT_FORM_INIT);
  const [editErrors, setEditErrors]       = useState({});
  const [editGuardando, setEditGuardando] = useState(false);
  const [busquedaNombre, setBusquedaNombre] = useState('');

  // Imágenes elegidas (File) todavía sin subir; se suben al guardar.
  const [imagenNueva, setImagenNueva] = useState(null);
  const [editImagen, setEditImagen]   = useState(null);

  const cargarRecetas = useCallback(async () => {
    try {
      setRecetasExistentes(await obtenerRecetasGlobales());
    } catch {
      setRecetasExistentes([]);
    }
  }, []);

  useEffect(() => {
    if (visible) cargarRecetas();
  }, [visible, cargarRecetas]);

  const recetasOrdenadas = [...recetasExistentes].sort((a, b) =>
    (a.nombre ?? '').localeCompare(b.nombre ?? '', 'es')
  );
  const recetasFiltradas = busquedaNombre.trim()
    ? recetasOrdenadas.filter(r => normalizarTexto(r.nombre).includes(normalizarTexto(busquedaNombre)))
    : recetasOrdenadas;
  const recetaSeleccionada = recetasExistentes.find(r => r.id === recetaEditId) ?? null;

  // ───────────────────────── Nueva ─────────────────────────
  function handleNombreChange(valor) {
    setForm(prev => ({ ...prev, nombre: valor }));
    setErrors(prev => ({ ...prev, nombre: undefined }));
  }

  function handleAgregarIngrediente() {
    setForm(prev => ({
      ...prev,
      ingredientes: [...prev.ingredientes, crearIngredienteVacio()],
    }));
  }

  function handleEliminarIngrediente(id) {
    setForm(prev => ({
      ...prev,
      ingredientes: prev.ingredientes.filter(ing => ing.id !== id),
    }));
    setErrors(prev => ({ ...prev, ingredientesDetalle: undefined }));
  }

  function handleIngredienteChange(id, campo, valor) {
    setForm(prev => ({
      ...prev,
      ingredientes: prev.ingredientes.map(ing =>
        ing.id === id ? { ...ing, [campo]: valor } : ing
      ),
    }));
  }

  // Paso 1: valida el formulario. Si está todo bien, pide confirmación
  // antes de crear (después no se podrán agregar ni quitar ingredientes).
  function handleGuardar(e) {
    e.preventDefault();
    setErrors({});

    const erroresValidacion = validarReceta(form, recetasExistentes);
    if (!esRecetaValida(erroresValidacion)) {
      setErrors(erroresValidacion);
      return;
    }

    setConfirmarCreacion(true);
  }

  // Paso 2: el usuario confirmó; recién ahí se crea la receta.
  async function handleConfirmarCreacion() {
    setConfirmarCreacion(false);
    setErrors({});
    setGuardando(true);
    try {
      const creada = await crearRecetaGlobal(form, imagenNueva);
      onGuardado?.(creada);
      setForm({ nombre: '', ingredientes: [crearIngredienteVacio()] });
      setImagenNueva(null);
      await cargarRecetas();
      mostrarExito('Receta creada correctamente');
    } catch (err) {
      setErrors(err?.errores ?? { general: 'No se pudo guardar la receta. Intenta nuevamente.' });
    } finally {
      setGuardando(false);
    }
  }

  // ───────────────────────── Editar ─────────────────────────
  function handleSeleccionarReceta(receta) {
    setRecetaEditId(receta.id);
    setEditForm({
      nombre: receta.nombre ?? '',
      ingredientes: (receta.ingredientes ?? []).map(ing => ({
        ...ing,
        cantidad: String(ing.cantidad ?? ''),
        equivalencia: ing.equivalencia ?? '',
      })),
    });
    setEditErrors({});
  }

  function handleVolverALista() {
    setRecetaEditId(null);
    setEditImagen(null);
    setEditForm(EDIT_FORM_INIT);
    setEditErrors({});
  }

  function handleEditNombreChange(valor) {
    setEditForm(prev => ({ ...prev, nombre: valor }));
    setEditErrors(prev => ({ ...prev, nombre: undefined }));
  }

  function handleEditIngredienteChange(id, campo, valor) {
    setEditForm(prev => ({
      ...prev,
      ingredientes: prev.ingredientes.map(ing =>
        ing.id === id ? { ...ing, [campo]: valor } : ing
      ),
    }));
    setEditErrors(prev => ({ ...prev, ingredientesDetalle: undefined }));
  }

  async function handleGuardarEdicion(e) {
    e.preventDefault();
    if (!recetaEditId) return;
    setEditErrors({});

    if (existeNombreReceta(editForm.nombre, recetasExistentes, recetaEditId)) {
      setEditErrors({ nombre: 'Ya existe una receta con este nombre' });
      return;
    }

    setEditGuardando(true);
    try {
      const actualizada = await actualizarRecetaGlobal(
        recetaEditId, editForm, editImagen, recetaSeleccionada?.imagenPath,
      );
      onGuardado?.(actualizada);
      await cargarRecetas();
      handleVolverALista();
      mostrarExito('Receta actualizada correctamente');
    } catch (err) {
      setEditErrors(err?.errores ?? { general: 'No se pudieron guardar los cambios. Intenta nuevamente.' });
    } finally {
      setEditGuardando(false);
    }
  }

  // ───────────────────────── Navegación ─────────────────────────
  function handleClose() {
    setTab('nuevo');
    setForm(FORM_INIT);
    setErrors({});
    setConfirmarCreacion(false);
    setImagenNueva(null);
    setBusquedaNombre('');
    ocultarExito();
    handleVolverALista();
    onClose();
  }

  function handleCambiarTab(nuevoTab) {
    setTab(nuevoTab);
    setErrors({});
    setBusquedaNombre('');
    ocultarExito();
    handleVolverALista();
  }

  if (!visible) return null;

  const erroresIngredientes     = errors.ingredientesDetalle ?? [];
  const erroresIngredientesEdit = editErrors.ingredientesDetalle ?? [];

  const estiloTab = (activa) => ({
    flex: 1,
    backgroundColor: activa ? 'var(--c-btnBg, #1B1B1B)' : 'transparent',
    color: activa ? 'var(--c-btnText, #fff)' : 'var(--c-textSecondary, #7F8C8D)',
    border: '1px solid var(--c-border, #E4E2DD)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  });

  const etiquetaOpcional = (
    <span style={{ color: 'var(--c-textSecondary, #7F8C8D)', fontWeight: 400 }}> (opcional)</span>
  );

  return (
    <div className="inv-modal-overlay" onClick={handleClose}>
      <div className="inv-modal-sheet inv-modal-sheet-tall" onClick={(e) => e.stopPropagation()}>
        <div className="inv-modal-handle" />
        <div className="inv-modal-row-between" style={{ marginBottom: 6 }}>
          <h2 className="inv-modal-title">{tab === 'nuevo' ? 'Nueva receta global' : 'Recetas registradas'}</h2>
          <button type="button" className="inv-modal-close" onClick={handleClose} aria-label="Cerrar">
            <FiX size={20} />
          </button>
        </div>

        <p className="inv-modal-hint-inline" style={{ marginBottom: 14, display: 'block' }}>
          Plantilla única de ingredientes para todo el sistema. El precio, el estado y los
          productos de inventario se definen después, por cada local.
        </p>

        <MensajeExito texto={mensajeExito} />

        {/* Selector de pestaña */}
        <div className="inv-modal-row" style={{ gap: 8, marginBottom: 16 }}>
          <button
            type="button"
            onClick={() => handleCambiarTab('nuevo')}
            className="inv-modal-btn"
            style={estiloTab(tab === 'nuevo')}
          >
            <FiPlusCircle size={14} /> Nueva
          </button>
          <button
            type="button"
            onClick={() => handleCambiarTab('editar')}
            className="inv-modal-btn"
            style={estiloTab(tab === 'editar')}
          >
            <FiClipboard size={14} /> Editar
          </button>
        </div>

        {/* ── Pestaña Nueva ── */}
        {tab === 'nuevo' && (
          <form className="inv-modal-scroll" onSubmit={handleGuardar}>
            {errors.general && <p className="inv-modal-errortext" style={{ marginBottom: 10 }}>{errors.general}</p>}

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Nombre de la receta <span style={{ color: '#E24B4A' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={errors.nombre ? { borderColor: '#E24B4A' } : undefined}
                type="text"
                placeholder="Ej: Completo Italiano"
                value={form.nombre}
                onChange={(e) => handleNombreChange(e.target.value)}
              />
              {errors.nombre && <p className="inv-modal-errortext">{errors.nombre}</p>}
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">Imagen de la receta{etiquetaOpcional}</label>
              <SelectorImagen
                archivo={imagenNueva}
                onChange={setImagenNueva}
                error={errors.imagen}
                disabled={guardando}
              />
            </div>

            <div className="inv-modal-row-between" style={{ marginTop: 10, marginBottom: 8 }}>
              <label className="inv-modal-formlabel" style={{ margin: 0 }}>
                Ingredientes <span style={{ color: '#E24B4A' }}>*</span>
              </label>
              <button
                type="button"
                onClick={handleAgregarIngrediente}
                className="inv-modal-btn inv-modal-btn-secondary"
                style={{ padding: '6px 12px', fontSize: 12.5 }}
              >
                + Agregar ingrediente
              </button>
            </div>
            {errors.ingredientes && <p className="inv-modal-errortext" style={{ marginBottom: 8 }}>{errors.ingredientes}</p>}

            {form.ingredientes.map((ingrediente, index) => {
              const erroresIng = erroresIngredientes[index] ?? {};
              return (
                <div
                  key={ingrediente.id}
                  style={{
                    border: '1px solid var(--c-border, #E4E2DD)', borderRadius: 10,
                    padding: '12px', marginBottom: 10,
                  }}
                >
                  <div className="inv-modal-row-between" style={{ marginBottom: 8 }}>
                    <span style={{ fontWeight: 600, fontSize: 12.5, color: 'var(--c-textSecondary, #7F8C8D)' }}>
                      Ingrediente {index + 1}
                    </span>
                    {form.ingredientes.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleEliminarIngrediente(ingrediente.id)}
                        className="inv-modal-close"
                        style={{ width: 24, height: 24 }}
                        aria-label="Eliminar ingrediente"
                      >
                        <FiX size={14} />
                      </button>
                    )}
                  </div>

                  <div className="inv-modal-formgroup" style={{ marginBottom: 8 }}>
                    <label className="inv-modal-formlabel">Nombre</label>
                    <input
                      className="inv-modal-input"
                      style={erroresIng.nombre ? { borderColor: '#E24B4A' } : undefined}
                      type="text"
                      placeholder="Ej: Pan"
                      value={ingrediente.nombre}
                      onChange={(e) => handleIngredienteChange(ingrediente.id, 'nombre', e.target.value)}
                    />
                    {erroresIng.nombre && <p className="inv-modal-errortext">{erroresIng.nombre}</p>}
                  </div>

                  <div className="inv-modal-row" style={{ gap: 8 }}>
                    <div className="inv-modal-formgroup" style={{ marginBottom: 8, flex: 1 }}>
                      <label className="inv-modal-formlabel">Cantidad</label>
                      <input
                        className="inv-modal-input"
                        style={erroresIng.cantidad ? { borderColor: '#E24B4A' } : undefined}
                        type="number"
                        min="0"
                        step="any"
                        placeholder="Ej: 80"
                        value={ingrediente.cantidad}
                        onChange={(e) => handleIngredienteChange(ingrediente.id, 'cantidad', e.target.value)}
                      />
                      {erroresIng.cantidad && <p className="inv-modal-errortext">{erroresIng.cantidad}</p>}
                    </div>

                    <div className="inv-modal-formgroup" style={{ marginBottom: 8, width: 100 }}>
                      <label className="inv-modal-formlabel">Unidad</label>
                      <select
                        className="inv-modal-input"
                        style={erroresIng.unidadMedida ? { borderColor: '#E24B4A' } : undefined}
                        value={ingrediente.unidadMedida}
                        onChange={(e) => handleIngredienteChange(ingrediente.id, 'unidadMedida', e.target.value)}
                      >
                        {UNIDADES_MEDIDA_RECETA.map(u => (
                          <option key={u.value} value={u.value}>{u.label}</option>
                        ))}
                      </select>
                      {erroresIng.unidadMedida && <p className="inv-modal-errortext">{erroresIng.unidadMedida}</p>}
                    </div>
                  </div>

                  <div className="inv-modal-formgroup">
                    <label className="inv-modal-formlabel">Equivalencia{etiquetaOpcional}</label>
                    <input
                      className="inv-modal-input"
                      style={erroresIng.equivalencia ? { borderColor: '#E24B4A' } : undefined}
                      type="text"
                      placeholder="Ej: 1 marraqueta"
                      value={ingrediente.equivalencia}
                      onChange={(e) => handleIngredienteChange(ingrediente.id, 'equivalencia', e.target.value)}
                    />
                    {erroresIng.equivalencia && <p className="inv-modal-errortext">{erroresIng.equivalencia}</p>}
                  </div>
                </div>
              );
            })}

            <div className="inv-modal-row" style={{ gap: 10, marginTop: 6, marginBottom: 8 }}>
              <button type="button" className="inv-modal-btn inv-modal-btn-secondary" onClick={handleClose}>
                Cancelar
              </button>
              <button type="submit" className="inv-modal-btn inv-modal-btn-primary" disabled={guardando}>
                {guardando ? 'Guardando...' : 'Guardar receta'}
              </button>
            </div>
          </form>
        )}

        {/* ── Pestaña Editar: lista ── */}
        {tab === 'editar' && !recetaSeleccionada && (
          <div className="inv-modal-scroll">
            {recetasOrdenadas.length > 0 && (
              <div className="inv-modal-formgroup" style={{ marginBottom: 12 }}>
                <label className="inv-modal-formlabel">Buscar receta por nombre</label>
                <input
                  className="inv-modal-input"
                  type="text"
                  placeholder="Ej: Completo Italiano"
                  value={busquedaNombre}
                  onChange={(e) => setBusquedaNombre(e.target.value)}
                />
              </div>
            )}

            {recetasOrdenadas.length === 0 ? (
              <div className="inv-modal-recom-empty">
                <FiCheckCircle size={20} color="#639922" />
                <span>Aún no hay recetas registradas</span>
              </div>
            ) : recetasFiltradas.length === 0 ? (
              <div className="inv-modal-recom-empty">
                <FiAlertTriangle size={20} color="#8A6D1D" />
                <span>No hay recetas con ese nombre</span>
              </div>
            ) : (
              <div className="inv-modal-recom-list">
                {recetasFiltradas.map(r => {
                  const cantidadIngredientes = (r.ingredientes ?? []).length;
                  return (
                    <button
                      type="button"
                      key={r.id}
                      onClick={() => handleSeleccionarReceta(r)}
                      className="inv-modal-row-between"
                      style={{
                        width: '100%', textAlign: 'left', padding: '10px 12px',
                        border: '1px solid var(--c-border, #E4E2DD)', borderRadius: 10,
                        background: 'transparent', cursor: 'pointer', marginBottom: 8,
                      }}
                    >
                      <div className="inv-modal-row" style={{ gap: 10 }}>
                        <span className="inv-avatar-lg" style={{ width: 34, height: 34, fontSize: 13 }}>{getInitials(r.nombre)}</span>
                        <div>
                          <p style={{ margin: 0, fontWeight: 600, fontSize: 13.5 }}>{r.nombre}</p>
                          <p style={{ margin: 0, fontSize: 12, color: 'var(--c-textSecondary, #7F8C8D)' }}>
                            {cantidadIngredientes} {cantidadIngredientes === 1 ? 'ingrediente' : 'ingredientes'}
                          </p>
                        </div>
                      </div>
                      <FiChevronRight size={16} color="var(--c-textSecondary, #7F8C8D)" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ── Pestaña Editar: formulario de la receta seleccionada ── */}
        {tab === 'editar' && recetaSeleccionada && (
          <form className="inv-modal-scroll" onSubmit={handleGuardarEdicion}>
            <button
              type="button"
              onClick={handleVolverALista}
              className="inv-modal-row"
              style={{ gap: 4, background: 'none', border: 'none', padding: 0, marginBottom: 12, cursor: 'pointer', color: 'var(--c-textSecondary, #7F8C8D)' }}
            >
              <FiChevronLeft size={16} /> Volver a la lista
            </button>

            {editErrors.general && <p className="inv-modal-errortext" style={{ marginBottom: 10 }}>{editErrors.general}</p>}

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Nombre de la receta <span style={{ color: '#E24B4A' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={editErrors.nombre ? { borderColor: '#E24B4A' } : undefined}
                type="text"
                value={editForm.nombre}
                onChange={(e) => handleEditNombreChange(e.target.value)}
              />
              {editErrors.nombre && <p className="inv-modal-errortext">{editErrors.nombre}</p>}
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">Imagen de la receta{etiquetaOpcional}</label>
              <SelectorImagen
                archivo={editImagen}
                urlActual={recetaSeleccionada.imagenUrl}
                onChange={setEditImagen}
                error={editErrors.imagen}
                disabled={editGuardando}
              />
            </div>

            <label className="inv-modal-formlabel" style={{ marginTop: 10 }}>Ingredientes</label>
            <p className="inv-modal-hint-inline" style={{ marginBottom: 8, display: 'block' }}>
              Solo se puede modificar la cantidad y la equivalencia de cada ingrediente.
            </p>
            {editErrors.ingredientes && <p className="inv-modal-errortext" style={{ marginBottom: 8 }}>{editErrors.ingredientes}</p>}

            {editForm.ingredientes.map((ingrediente, index) => {
              const erroresIng = erroresIngredientesEdit[index] ?? {};
              return (
                <div
                  key={ingrediente.id}
                  style={{
                    border: '1px solid var(--c-border, #E4E2DD)', borderRadius: 10,
                    padding: '12px', marginBottom: 10,
                  }}
                >
                  <span style={{ display: 'block', fontWeight: 600, fontSize: 12.5, marginBottom: 8, color: 'var(--c-textSecondary, #7F8C8D)' }}>
                    Ingrediente {index + 1}
                  </span>

                  <div className="inv-modal-formgroup" style={{ marginBottom: 8 }}>
                    <label className="inv-modal-formlabel">Nombre</label>
                    <input className="inv-modal-input" type="text" value={ingrediente.nombre} disabled />
                    {erroresIng.nombre && <p className="inv-modal-errortext">{erroresIng.nombre}</p>}
                  </div>

                  <div className="inv-modal-row" style={{ gap: 8 }}>
                    <div className="inv-modal-formgroup" style={{ marginBottom: 8, flex: 1 }}>
                      <label className="inv-modal-formlabel">Cantidad</label>
                      <input
                        className="inv-modal-input"
                        style={erroresIng.cantidad ? { borderColor: '#E24B4A' } : undefined}
                        type="text"
                        inputMode="decimal"
                        placeholder="Ej: 80"
                        value={ingrediente.cantidad}
                        onChange={(e) => handleEditIngredienteChange(ingrediente.id, 'cantidad', limpiarCantidad(e.target.value))}
                      />
                      {erroresIng.cantidad && <p className="inv-modal-errortext">{erroresIng.cantidad}</p>}
                    </div>

                    <div className="inv-modal-formgroup" style={{ marginBottom: 8, width: 100 }}>
                      <label className="inv-modal-formlabel">Unidad</label>
                      <select className="inv-modal-input" value={ingrediente.unidadMedida} disabled>
                        {UNIDADES_MEDIDA_RECETA.map(u => (
                          <option key={u.value} value={u.value}>{u.label}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="inv-modal-formgroup">
                    <label className="inv-modal-formlabel">Equivalencia{etiquetaOpcional}</label>
                    <input
                      className="inv-modal-input"
                      type="text"
                      placeholder="Ej: 1 marraqueta"
                      value={ingrediente.equivalencia}
                      onChange={(e) => handleEditIngredienteChange(ingrediente.id, 'equivalencia', e.target.value)}
                    />
                  </div>
                </div>
              );
            })}

            <div className="inv-modal-row" style={{ gap: 10, marginTop: 6, marginBottom: 8 }}>
              <button type="button" className="inv-modal-btn inv-modal-btn-secondary" onClick={handleVolverALista}>
                Cancelar
              </button>
              <button type="submit" className="inv-modal-btn inv-modal-btn-primary" disabled={editGuardando}>
                {editGuardando ? 'Guardando...' : 'Actualizar receta'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* ── Confirmación antes de crear la receta ── */}
      {confirmarCreacion && (
        <div
          onClick={(e) => { e.stopPropagation(); setConfirmarCreacion(false); }}
          style={{
            position: 'fixed', inset: 0, zIndex: 1100,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 20, backgroundColor: 'rgba(0, 0, 0, 0.45)',
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirmar-receta-titulo"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%', maxWidth: 380, padding: 20, borderRadius: 14,
              backgroundColor: 'var(--c-surface, #fff)',
              border: '1px solid var(--c-border, #E4E2DD)',
            }}
          >
            <div className="inv-modal-row" style={{ gap: 10, marginBottom: 10 }}>
              <FiAlertTriangle size={22} color="#8A6D1D" />
              <h3 id="confirmar-receta-titulo" style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
                ¿Crear la receta?
              </h3>
            </div>
            <p style={{ margin: '0 0 8px', fontSize: 13.5, lineHeight: 1.45 }}>
              Una vez creada, <strong>no podrás agregar ni quitar ingredientes</strong>.
              Solo podrás editar el nombre de la receta, la cantidad y la equivalencia de cada ingrediente.
            </p>
            <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--c-textSecondary, #7F8C8D)' }}>
              Revisa que todo esté correcto. ¿Estás seguro de crear la receta?
            </p>
            <div className="inv-modal-row" style={{ gap: 10 }}>
              <button
                type="button"
                className="inv-modal-btn inv-modal-btn-secondary"
                onClick={() => setConfirmarCreacion(false)}
              >
                Revisar
              </button>
              <button
                type="button"
                className="inv-modal-btn inv-modal-btn-primary"
                onClick={handleConfirmarCreacion}
              >
                Sí, crear receta
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}