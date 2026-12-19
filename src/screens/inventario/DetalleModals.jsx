import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import BarcodeScanner from '../../components/BarcodeScanner';
import EscanerCamara from './EscanerCamara';
import { useTheme } from '../../context/ThemeContext';
import {
  FiX, FiAlertOctagon, FiClock, FiClipboard,
  FiCheckCircle, FiAlertTriangle, FiArrowDown, FiChevronLeft,
  FiChevronRight, FiUsers, FiUserPlus, FiPlusCircle, FiImage, FiCamera, FiPackage,
} from 'react-icons/fi';
import { Badge, LocalChip, ToggleSwitch } from './InventarioShared';
import { EtiquetaDesactivado } from './AlertasInventarioShared';
import AsignarProveedorEnLocalesFlujo from './AsignarProveedorEnLocalesFlujo';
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
import ContenidoPorUnidadInput from './ContenidoPorUnidadInput';
import AvisoCentral from '../../components/AvisoCentral';
import ImagenConFallback, { FOTO_CUBRE, CONTENEDOR_FOTO } from '../../components/ImagenConFallback';
import { contenidoDesdeIngreso, ingresoDesdeContenido } from '../../models/UnidadesMedidaModel';
import { CATEGORIAS, UNIDADES_MEDIDA, convertirBaseAIngreso } from './gestionProductosData';
import { useCategorias } from '../../controllers/useCategorias';
import { agregarCategoria, validarNombreCategoria, normalizarCategoria } from '../../controllers/CategoriaControl';
import { buscarProductoExterno, descargarImagenExterna, elegirCategoriaExterna } from '../../controllers/ProductoExternoControl';
import { esCodigoInterno, generarCodigoGranel } from '../../controllers/CodigoInternoControl';
import {
  normalizarCodigo, validarCodigoBarra, esCodigoGranel,
} from './codigoBarraUtils';
import RegistroEnLocalesFlujo from './RegistroEnLocalesFlujo';
import { cambiarOfertaActivaProductoLocal, registrarMermaPorVencimiento, obtenerProductoLocal } from '../../controllers/LocalProductoControl';
import { useAuth, localesAsignados } from '../../controllers/AuthContext';
import '../../css/DetalleModals.css';
import '../../css/GestionProductos.css';

// ─── Mensaje de éxito reutilizable (banner verde con auto-ocultado) ─────────
function useMensajeExito(duracion = 0) {
  const [mensaje, setMensaje] = useState('');
  const timerRef = useRef(null);

  const mostrar = useCallback((texto) => {
    clearTimeout(timerRef.current);
    setMensaje(texto);
    if (duracion > 0) timerRef.current = setTimeout(() => setMensaje(''), duracion);
  }, [duracion]);

  const ocultar = useCallback(() => {
    clearTimeout(timerRef.current);
    setMensaje('');
  }, []);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  return [mensaje, mostrar, ocultar];
}

function MensajeExito({ texto, onCerrar }) {
  return <AvisoCentral aviso={texto ? { tipo: 'exito', texto } : null} onAceptar={onCerrar} />;
}

// ─── Selector de imagen ───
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
    e.target.value = '';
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
            border: `1.5px ${src ? 'solid' : 'dashed'} ${mensajeError ? 'var(--color-peligro)' : 'var(--c-border, var(--color-borde))'}`,
            background: 'var(--c-surface2, transparent)',
            color: 'var(--c-textSecondary, var(--color-texto-secundario))',
          }}
        >
          <ImagenConFallback url={src} alt="Vista previa" fallback={<FiImage size={24} />} style={FOTO_CUBRE} />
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

// ─── Modal detalle de stock ───
// ─── Foto del producto en la cabecera de los modales de detalle (sin foto no se muestra nada) ───
function FotoDetalle({ item }) {
  if (!item.imagenUrl) return null;
  return (
    <span
      style={{
        width: 52, height: 52, flexShrink: 0, borderRadius: 12, overflow: 'hidden',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'var(--c-surface2, var(--color-info-fondo))', color: 'var(--c-textSecondary)',
      }}
    >
      <ImagenConFallback url={item.imagenUrl} alt={item.nombre} fallback={<FiPackage size={22} />} style={FOTO_CUBRE} />
    </span>
  );
}

export function ModalDetalleStock({ item, onClose, onVerVencimiento }) {
  if (!item) return null;
  const level      = getLevel(item);
  const pct        = getPct(item);
  const isCritical = ['critical', 'out'].includes(level);
  const barColor   = isCritical ? 'var(--color-peligro)' : level === 'low' ? 'var(--color-aviso)' : 'var(--color-exito)';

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
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <FotoDetalle item={item} />
            <div style={{ minWidth: 0 }}>
              <h2 className="inv-modal-title">{item.nombre}</h2>
              <div style={{ marginTop: 4 }}><LocalChip local={item.local} /></div>
            </div>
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
              background: 'var(--color-peligro-fondo)', border: '1px solid #F5A6A6', color: 'var(--color-peligro-texto)',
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
                  background: 'var(--color-peligro)', color: '#fff', fontSize: 13, fontWeight: 600,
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

// ─── Piezas flotantes reutilizables ───
const ESTILO_BOTON = {
  base: {
    flex: 1, padding: '10px 14px', borderRadius: 10, fontSize: 14, fontWeight: 600,
    cursor: 'pointer', border: '1px solid transparent',
  },
  neutro:  { background: 'transparent', color: 'var(--c-textPrimary, #1a1a1a)', borderColor: 'rgba(128,128,128,.45)' },
  oferta:  { background: 'var(--color-aviso)', color: '#fff' },
  peligro: { background: 'var(--color-peligro)', color: '#fff' },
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
          <p style={{ color: 'var(--color-peligro)', fontSize: 13, margin: '12px 0 0' }}>{error}</p>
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

export function AvisosFlotantes({ avisos, onDescartar }) {
  const primero = avisos?.[0];
  if (!primero) return null;
  return (
    <AvisoCentral
      aviso={{ tipo: 'info', titulo: 'Aviso automático', texto: primero.texto }}
      onAceptar={() => onDescartar(primero.id)}
    />
  );
}

// ─── Modal detalle de vencimiento ───
const textoDias = (n) => `${n} ${n === 1 ? 'día' : 'días'}`;

export function ModalDetalleVencimiento({ item, onClose, onAviso }) {
  const [confirmando, setConfirmando] = useState(null);
  const [procesando, setProcesando]   = useState(false);
  const [error, setError]             = useState('');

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
    ? { bg: 'var(--color-peligro-fondo)', border: '#F5A6A6', text: 'var(--color-peligro-texto)' }
    : { bg: 'var(--color-aviso-fondo)', border: '#FAC775', text: 'var(--color-aviso-texto)' };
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <FotoDetalle item={item} />
            <div style={{ minWidth: 0 }}>
              <h2 className="inv-modal-title">{item.nombre}</h2>
              <div style={{ marginTop: 4 }}><LocalChip local={item.local} /></div>
            </div>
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

        {/* ─── Oferta (solo si aún no venció) ─── */}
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

        {/* ─── Vencido: eliminar el stock ─── */}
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

// ─── Modal detalle de proveedor ───
export function ModalDetalleProveedor({ proveedor, onClose, stockSugerido, localActivo }) {
  if (!proveedor) return null;
  const visitaHoy = proveedor.dias.includes(HOY_IDX);

  const mostrarSugerencia = stockSugerido !== undefined;
  const stockRecomendado = stockSugerido ?? [];
  const porReponer   = stockRecomendado.filter(i => !i.inactivo);
  const desactivados = stockRecomendado.filter(i => i.inactivo);

  const renderTarjeta = (item) => {
    const inactivo     = !!item.inactivo;
    const level        = item.nivel ?? getLevel(item);
    const isCritical   = ['critical', 'out'].includes(level);
    const accentColor  = inactivo ? '#9A9A9A' : isCritical ? 'var(--color-peligro)' : 'var(--color-aviso)';
    const bgColor      = isCritical ? 'var(--color-peligro-fondo)' : 'var(--color-aviso-fondo)';
    const faltante     = item.faltante ?? Math.max(0, item.min - item.qty);
    const badgeLabel   = level === 'out' ? 'Sin stock' : isCritical ? 'Crítico' : 'Stock bajo';
    return (
      <div key={item.id} className="inv-modal-recom-card" style={{ borderLeftColor: accentColor, opacity: inactivo ? 0.65 : 1 }}>
        <span className="inv-modal-recom-icon" style={{ backgroundColor: inactivo ? 'rgba(128,128,128,.15)' : bgColor }}>
          {isCritical ? <FiAlertTriangle size={14} color={accentColor} /> : <FiArrowDown size={14} color={accentColor} />}
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="inv-modal-row-between" style={{ marginBottom: 2 }}>
            <span className="inv-modal-recom-nombre">
              {item.nombre}{inactivo && <EtiquetaDesactivado />}
            </span>
            {!inactivo && <Badge label={badgeLabel} level={isCritical ? 'critical' : 'low'} />}
          </div>
          <LocalChip local={item.local} />
          <div className="inv-modal-row-between" style={{ marginTop: 6 }}>
            <span className="inv-modal-recom-meta">
              Stock: <b style={{ color: accentColor }}>{item.qty} {item.unit}</b>
            </span>
            {inactivo ? (
              <span className="inv-modal-recom-meta">No se repone</span>
            ) : faltante > 0 && (
              <span className="inv-modal-recom-sugerido" style={{ color: accentColor }}>
                Pedir &ge; {faltante.toFixed(1)} {item.unit}
              </span>
            )}
          </div>
        </div>
      </div>
    );
  };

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
              <FiClipboard size={18} color="var(--color-aviso-texto)" />
              <span>Este proveedor visita hoy. Recuerda preparar el pedido.</span>
            </div>
          )}

          {mostrarSugerencia && (
          <>
          <p className="inv-modal-label" style={{ marginBottom: 4 }}>
            POR REPONER · {porReponer.length} PRODUCTO{porReponer.length !== 1 ? 'S' : ''}
          </p>
          <p style={{ fontSize: 12, color: 'var(--c-textSecondary, var(--color-texto-secundario))', margin: '0 0 10px' }}>
            Productos activos con stock bajo{localActivo ? ` en ${LOCAL_LABELS[localActivo] ?? localActivo}` : ''} que este proveedor ya ha repuesto.
          </p>

          {porReponer.length === 0 ? (
            <div className="inv-modal-recom-empty">
              <FiCheckCircle size={20} color="var(--color-exito)" />
              <span>Ningún producto de este proveedor necesita reposición</span>
            </div>
          ) : (
            <div className="inv-modal-recom-list">{porReponer.map(renderTarjeta)}</div>
          )}

          {desactivados.length > 0 && (
            <div style={{ marginTop: 20, paddingTop: 14, borderTop: '1px solid var(--c-border, rgba(128,128,128,.25))' }}>
              <p className="inv-modal-label" style={{ marginBottom: 4 }}>
                DESACTIVADOS · {desactivados.length} PRODUCTO{desactivados.length !== 1 ? 'S' : ''}
              </p>
              <p style={{ fontSize: 12, color: 'var(--c-textSecondary, var(--color-texto-secundario))', margin: '0 0 10px' }}>
                Productos que ya no se venden o no se piden. No es necesario reponerlos.
              </p>
              <div className="inv-modal-recom-list">{desactivados.map(renderTarjeta)}</div>
            </div>
          )}
          </>
          )}
        </div>
      </div>
    </div>
  );
}
// ─── Modal gestión de proveedores (nodo global) ───
export function ModalGestionProveedores({ visible, onClose }) {
  const FORM_INIT = { nombre: '', empresa: '', telefono: '' };

  const [tab, setTab] = useState('nuevo');
  const [mensajeExito, mostrarExito, ocultarExito] = useMensajeExito();

  // ─── Pestaña "Nuevo" ───
  const [form, setForm]           = useState(FORM_INIT);
  const [errors, setErrors]       = useState({});
  const [guardando, setGuardando] = useState(false);
  const [proveedorNuevo, setProveedorNuevo] = useState(null);

  // ─── Pestaña "Editar" ───
  const [listaGlobal, setListaGlobal]     = useState([]);
  const [proveedorEditId, setProveedorEditId] = useState(null);
  const [editForm, setEditForm]           = useState({ nombre: '', telefono: '' });
  const [editErrors, setEditErrors]       = useState({});
  const [editGuardando, setEditGuardando] = useState(false);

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
      const creado = await crearProveedorGlobal(form);
      const id = typeof creado === 'string' ? creado : creado?.id;
      const datos = { id, nombre: form.nombre, empresa: form.empresa, telefono: form.telefono };
      setForm(FORM_INIT);
      // Con el id del proveedor nuevo se continúa directo al flujo de asignación a locales.
      if (id) setProveedorNuevo(datos);
      else mostrarExito('Proveedor creado correctamente');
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
    <>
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
          Datos generales del proveedor. Al guardarlo podrás asignarlo a tus locales y definir sus días de visita.
        </p>

        <MensajeExito texto={mensajeExito} onCerrar={ocultarExito} />

        {/* ─── Selector de pestaña ─── */}
        <div className="inv-modal-row" style={{ gap: 8, marginBottom: 16 }}>
          <button
            type="button"
            onClick={() => handleCambiarTab('nuevo')}
            className="inv-modal-btn"
            style={{
              flex: 1,
              backgroundColor: tab === 'nuevo' ? 'var(--c-btnBg, var(--color-texto))' : 'transparent',
              color: tab === 'nuevo' ? 'var(--c-btnText, #fff)' : 'var(--c-textSecondary, var(--color-texto-secundario))',
              border: '1px solid var(--c-border, var(--color-borde))',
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
              backgroundColor: tab === 'editar' ? 'var(--c-btnBg, var(--color-texto))' : 'transparent',
              color: tab === 'editar' ? 'var(--c-btnText, #fff)' : 'var(--c-textSecondary, var(--color-texto-secundario))',
              border: '1px solid var(--c-border, var(--color-borde))',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            }}
          >
            <FiUsers size={14} /> Editar
          </button>
        </div>

        {/* ─── Pestaña Nuevo ─── */}
        {tab === 'nuevo' && (
          <form className="inv-modal-scroll" onSubmit={handleGuardarNuevo}>
            {errors.general && <p className="inv-modal-errortext" style={{ marginBottom: 10 }}>{errors.general}</p>}

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Nombre del contacto <span style={{ color: 'var(--color-peligro)' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={errors.nombre ? { borderColor: 'var(--color-peligro)' } : undefined}
                type="text"
                placeholder="Ej: Juan Pérez"
                value={form.nombre}
                onChange={(e) => setForm(prev => ({ ...prev, nombre: limpiarNombre(e.target.value) }))}
              />
              {errors.nombre && <p className="inv-modal-errortext">{errors.nombre}</p>}
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Empresa <span style={{ color: 'var(--color-peligro)' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={errors.empresa ? { borderColor: 'var(--color-peligro)' } : undefined}
                type="text"
                placeholder="Ej: Distribuidora Central SpA"
                value={form.empresa}
                onChange={(e) => setForm(prev => ({ ...prev, empresa: e.target.value }))}
              />
              {errors.empresa && <p className="inv-modal-errortext">{errors.empresa}</p>}
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Teléfono <span style={{ color: 'var(--color-peligro)' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={errors.telefono ? { borderColor: 'var(--color-peligro)' } : undefined}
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

        {/* ─── Pestaña Editar: lista ─── */}
        {tab === 'editar' && !proveedorSeleccionado && (
          <div className="inv-modal-scroll">
            {listaGlobal.length === 0 ? (
              <div className="inv-modal-recom-empty">
                <FiCheckCircle size={20} color="var(--color-exito)" />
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
                      border: '1px solid var(--c-border, var(--color-borde))', borderRadius: 10,
                      background: 'transparent', cursor: 'pointer', marginBottom: 8,
                    }}
                  >
                    <div className="inv-modal-row" style={{ gap: 10 }}>
                      <span className="inv-avatar-lg" style={{ width: 34, height: 34, fontSize: 13 }}>{getInitials(nombreProveedor(p))}</span>
                      <div>
                        <p style={{ margin: 0, fontWeight: 600, fontSize: 13.5 }}>{nombreProveedor(p)}</p>
                      </div>
                    </div>
                    <FiChevronRight size={16} color="var(--c-textSecondary, var(--color-texto-secundario))" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ─── Pestaña Editar: formulario del proveedor seleccionado ─── */}
        {tab === 'editar' && proveedorSeleccionado && (
          <form className="inv-modal-scroll" onSubmit={handleGuardarEdicion}>
            <button
              type="button"
              onClick={handleVolverALista}
              className="inv-modal-row"
              style={{ gap: 4, background: 'none', border: 'none', padding: 0, marginBottom: 12, cursor: 'pointer', color: 'var(--c-textSecondary, var(--color-texto-secundario))' }}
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
                Nombre del contacto <span style={{ color: 'var(--color-peligro)' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={editErrors.nombre ? { borderColor: 'var(--color-peligro)' } : undefined}
                type="text"
                value={editForm.nombre}
                onChange={(e) => setEditForm(prev => ({ ...prev, nombre: limpiarNombre(e.target.value) }))}
              />
              {editErrors.nombre && <p className="inv-modal-errortext">{editErrors.nombre}</p>}
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Teléfono <span style={{ color: 'var(--color-peligro)' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={editErrors.telefono ? { borderColor: 'var(--color-peligro)' } : undefined}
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

    {proveedorNuevo && (
      <AsignarProveedorEnLocalesFlujo
        proveedor={proveedorNuevo}
        onTerminar={(r) => { setProveedorNuevo(null); if (!r?.asignado) mostrarExito('Proveedor creado correctamente'); }}
      />
    )}
    </>
  );
}

// ─── Modal proveedores de un local ───
export function ModalNuevoProveedor(props) {
  const [mensajeExito, mostrarExito, ocultarExito] = useMensajeExito();
  return (
    <>
      <ModalProveedoresDelLocal {...props} mostrarExito={mostrarExito} />
      <MensajeExito texto={mensajeExito} onCerrar={ocultarExito} />
    </>
  );
}

function ModalProveedoresDelLocal({ visible, onClose, onGuardar, localFijo, pantallaCompleta = false, mostrarExito }) {
  const { colors } = useTheme();
  const [tab, setTab] = useState('asignar');

  // ─── Pestaña "Asignar" ───
  const [disponibles, setDisponibles]           = useState([]);
  const [cargandoDisponibles, setCargandoDisponibles] = useState(false);
  const [proveedorAsignarId, setProveedorAsignarId]   = useState(null);
  const [diasAsignar, setDiasAsignar]           = useState([]);
  const [erroresAsignar, setErroresAsignar]     = useState({});
  const [guardandoAsignar, setGuardandoAsignar] = useState(false);

  // ─── Pestaña "Editar" ───
  const [listaProveedores, setListaProveedores] = useState([]);
  const [proveedorEditId, setProveedorEditId]   = useState(null);
  const [editForm, setEditForm]     = useState({ dias: [] });
  const [editErrors, setEditErrors] = useState({});
  const [editGuardando, setEditGuardando] = useState(false);

  useEffect(() => {
    if (!visible || !localFijo) return undefined;
    const cancelar = suscribirProveedoresPorLocal(localFijo, setListaProveedores);
    return cancelar;
  }, [visible, localFijo]);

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
      mostrarExito('Proveedor asignado correctamente');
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
      mostrarExito('Proveedor actualizado correctamente');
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

  const col = LOCAL_COLORS[localFijo] || { bg: '#F8F9FA', text: 'var(--color-texto-secundario)' };

  const cuerpo = (
    <>
        {/* ─── Selector de pestaña ─── */}
        <div className="inv-modal-row" style={{ gap: 8, marginBottom: 16 }}>
          <button
            type="button"
            onClick={() => handleCambiarTab('asignar')}
            className="inv-modal-btn"
            style={{
              flex: 1,
              backgroundColor: tab === 'asignar' ? 'var(--c-btnBg, var(--color-texto))' : 'transparent',
              color: tab === 'asignar' ? 'var(--c-btnText, #fff)' : 'var(--c-textSecondary, var(--color-texto-secundario))',
              border: '1px solid var(--c-border, var(--color-borde))',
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
              backgroundColor: tab === 'editar' ? 'var(--c-btnBg, var(--color-texto))' : 'transparent',
              color: tab === 'editar' ? 'var(--c-btnText, #fff)' : 'var(--c-textSecondary, var(--color-texto-secundario))',
              border: '1px solid var(--c-border, var(--color-borde))',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            }}
          >
            <FiUsers size={14} /> Editar
          </button>
        </div>

        {/* ─── Pestaña Asignar: elegir proveedor ─── */}
        {tab === 'asignar' && !proveedorParaAsignar && (
          <div className="inv-modal-scroll">
            {cargandoDisponibles ? (
              <div className="inv-modal-recom-empty">
                <span>Cargando proveedores...</span>
              </div>
            ) : disponibles.length === 0 ? (
              <div className="inv-modal-recom-empty">
                <FiCheckCircle size={20} color="var(--color-exito)" />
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
                      border: '1px solid var(--c-border, var(--color-borde))', borderRadius: 10,
                      background: 'transparent', cursor: 'pointer', marginBottom: 8,
                    }}
                  >
                    <div className="inv-modal-row" style={{ gap: 10 }}>
                      <span className="inv-avatar-lg" style={{ width: 34, height: 34, fontSize: 13 }}>{getInitials(nombreProveedor(p))}</span>
                      <div>
                        <p style={{ margin: 0, fontWeight: 600, fontSize: 13.5 }}>{nombreProveedor(p)}</p>
                      </div>
                    </div>
                    <FiChevronRight size={16} color="var(--c-textSecondary, var(--color-texto-secundario))" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ─── Pestaña Asignar: días de visita ─── */}
        {tab === 'asignar' && proveedorParaAsignar && (
          <form className="inv-modal-scroll" onSubmit={handleGuardarAsignacion}>
            <button
              type="button"
              onClick={handleVolverADisponibles}
              className="inv-modal-row"
              style={{ gap: 4, background: 'none', border: 'none', padding: 0, marginBottom: 12, cursor: 'pointer', color: 'var(--c-textSecondary, var(--color-texto-secundario))' }}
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
                Días de visita <span style={{ color: 'var(--color-peligro)' }}>*</span>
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

        {/* ─── Pestaña Editar: lista ─── */}
        {tab === 'editar' && !proveedorSeleccionado && (
          <div className="inv-modal-scroll">
            {listaProveedores.length === 0 ? (
              <div className="inv-modal-recom-empty">
                <FiCheckCircle size={20} color="var(--color-exito)" />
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
                      border: '1px solid var(--c-border, var(--color-borde))', borderRadius: 10,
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
                      <FiChevronRight size={16} color="var(--c-textSecondary, var(--color-texto-secundario))" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ─── Pestaña Editar: formulario del proveedor seleccionado ─── */}
        {tab === 'editar' && proveedorSeleccionado && (
          <form className="inv-modal-scroll" onSubmit={handleGuardarEdicion}>
            <button
              type="button"
              onClick={handleVolverALista}
              className="inv-modal-row"
              style={{ gap: 4, background: 'none', border: 'none', padding: 0, marginBottom: 12, cursor: 'pointer', color: 'var(--c-textSecondary, var(--color-texto-secundario))' }}
            >
              <FiChevronLeft size={16} /> Volver a la lista
            </button>

            {editErrors.general && <p className="inv-modal-errortext" style={{ marginBottom: 10 }}>{editErrors.general}</p>}

            <div className="inv-modal-row" style={{ gap: 10, marginBottom: 14 }}>
              <span className="inv-avatar-lg">{proveedorSeleccionado.initials}</span>
              <div>
                <p style={{ margin: 0, fontWeight: 600 }}>{nombreProveedor(proveedorSeleccionado)}</p>
                <p style={{ margin: 0, fontSize: 12.5, color: 'var(--c-textSecondary, var(--color-texto-secundario))' }}>
                  {proveedorSeleccionado.telefono}
                </p>
              </div>
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Días de visita <span style={{ color: 'var(--color-peligro)' }}>*</span>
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

            <div className="inv-modal-row-between" style={{ marginTop: 4, marginBottom: 14, padding: '10px 12px', border: '1px solid var(--c-border, var(--color-borde))', borderRadius: 10 }}>
              <div>
                <p style={{ margin: 0, fontWeight: 600, fontSize: 13.5 }}>
                  {proveedorSeleccionado.activo ? 'Proveedor activo' : 'Proveedor inactivo'}
                </p>
                <p style={{ margin: 0, fontSize: 12, color: 'var(--c-textSecondary, var(--color-texto-secundario))' }}>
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

// ─── Nueva categoría ───
function NuevaCategoria({ onCreada, disabled = false, sugerencia = null }) {
  const [abierto, setAbierto]     = useState(false);
  const [desdeSugerencia, setDesdeSugerencia] = useState(false);
  const [texto, setTexto]         = useState('');
  const [error, setError]         = useState('');
  const [guardando, setGuardando] = useState(false);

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
          style={{ flex: 1, ...(error ? { borderColor: 'var(--color-peligro)' } : null) }}
          type="text"
          autoFocus
          maxLength={40}
          placeholder="Nombre de la nueva categoría"
          value={texto}
          onChange={(e) => { setTexto(e.target.value.replace(/\p{N}/gu, '')); setError(''); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); agregar(); }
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

// ─── Modal: Registrar producto (nodo global) ───
export function ModalRegistrarProductoGlobal({ visible, onClose, onGuardado, onAbrirInventario, usarCamara = false }) {
  const FORM_INIT = { nombre: '', categoria: '', codigoBarra: '', unidadMedida: '', vence: true, contenido: '', unidadContenido: 'g' };
  const categorias = useCategorias(CATEGORIAS);

  const [tab, setTab] = useState('nuevo');
  const [mensajeExito, mostrarExito, ocultarExito] = useMensajeExito();
  const [camaraAbierta, setCamaraAbierta] = useState(false);

  const [paso, setPaso]                       = useState('codigo');
  const [codigoInput, setCodigoInput]         = useState('');
  const [verificando, setVerificando]         = useState(false);
  const [modoGranel, setModoGranel]           = useState(false);
  const [productoCreado, setProductoCreado]   = useState(null);
  const [categoriaPropuesta, setCategoriaPropuesta] = useState(null);
  const [imagenExterna, setImagenExterna]   = useState(null);
  const consultaRef = useRef(0);
  const [errorCodigo, setErrorCodigo]         = useState('');
  const [productoExistente, setProductoExistente] = useState(null);
  const [estadosLocales, setEstadosLocales] = useState(null);
  const estadosReqRef = useRef(0);
  const [avisoBusqueda, setAvisoBusqueda] = useState(null);

  const [form, setForm]           = useState(FORM_INIT);
  const [errors, setErrors]       = useState({});
  const [guardando, setGuardando] = useState(false);

  const { usuario } = useAuth();
  const localesUsuario = usuario?.rol === 'administrador'
    ? LOCALES_LIST
    : LOCALES_LIST.filter((l) => localesAsignados(usuario?.localAsignado || usuario?.local).includes(l));

  // ─── Pestaña "Editar" ───
  const [listaGlobal, setListaGlobal]         = useState([]);
  const [productoEditId, setProductoEditId]   = useState(null);
  const [editForm, setEditForm]               = useState({ nombre: '', categoria: CATEGORIAS[0] });
  const [editErrors, setEditErrors]           = useState({});
  const [editGuardando, setEditGuardando]     = useState(false);
  const [busquedaCodigo, setBusquedaCodigo]   = useState('');
  const codigoInputRef   = useRef(null);
  const busquedaInputRef = useRef(null);

  const [imagenNueva, setImagenNueva] = useState(null);
  const [editImagen, setEditImagen]   = useState(null);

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

  const limpiarCodigo = normalizarCodigo;

  function handleClose() {
    setCamaraAbierta(false);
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

  function handleEscanearBusqueda() {
    if (usarCamara) { setCamaraAbierta(true); return; }
    busquedaInputRef.current?.focus();
  }

  function handleEscanear() {
    if (usarCamara) { setCamaraAbierta(true); return; }
    codigoInputRef.current?.focus();
  }

  // Lectura con cámara: reutiliza la misma lógica que la pistola lectora
  function handleCamaraDetectada(codigo) {
    setCamaraAbierta(false);
    handleScan(codigo);
  }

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

  const escanerActivo = visible && !verificando && !productoCreado && !camaraAbierta && (
    (tab === 'nuevo' && paso === 'codigo')
    || (tab === 'editar' && !productoSeleccionado && productosOrdenados.length > 0)
  );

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
    const validacion = validarCodigoBarra(codigo);
    if (!validacion.valido) {
      setErrorCodigo(validacion.motivo);
      return;
    }
    setVerificando(true);
    try {
      const existente = await obtenerProductoPorCodigoBarra(codigo);
      if (existente) {
        setProductoExistente(existente);
        await cargarEstadosLocales(existente);
        return;
      }
      if (validacion.granel) {
        setErrorCodigo('Los códigos GR-0000 los asigna el sistema. Usa “Registrar producto a granel” para crear uno nuevo.');
        return;
      }
      setModoGranel(false);
      const interno = esCodigoInterno(codigo);
      const { datos, fallo } = interno ? { datos: null, fallo: false } : await buscarProductoExterno(codigo);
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
      const idConsulta = ++consultaRef.current;
      if (datos?.imagenUrl) {
        descargarImagenExterna(datos.imagenUrl).then((archivo) => {
          if (!archivo || idConsulta !== consultaRef.current || validarImagen(archivo)) return;
          setImagenExterna(archivo);
          setImagenNueva((actual) => actual ?? archivo);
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
        validarProducto({ ...form, codigoBarra: 'GR-0000' });
        const codigo = await generarCodigoGranel();
        datos = { ...form, codigoBarra: codigo };
      }
      // Contenido por unidad: solo aplica a productos por unidad
      const contenido = datos.unidadMedida === 'unidad'
        ? contenidoDesdeIngreso(datos.contenido, datos.unidadContenido)
        : { contenidoPorUnidad: 0, unidadContenido: null };
      const { contenido: _texto, unidadContenido: _unidad, ...base } = datos;
      const creado = await crearProductoGlobal({ ...base, ...contenido }, imagenNueva);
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

  // ─── Editar ───
  function handleSeleccionarProducto(p) {
    setProductoEditId(p.id);
    const { valor, unidad } = ingresoDesdeContenido(p.contenidoPorUnidad, p.unidadContenido);
    setEditForm({ nombre: p.nombre, categoria: p.categoria || CATEGORIAS[0], vence: p.vence !== false, contenido: valor, unidadContenido: unidad });
    setEditErrors({});
  }

  function handleVolverALista() {
    setProductoEditId(null);
    setEditImagen(null);
    setEditForm({ nombre: '', categoria: CATEGORIAS[0], vence: true, contenido: '', unidadContenido: 'g' });
    setEditErrors({});
  }

  async function handleGuardarEdicion(e) {
    e.preventDefault();
    if (!productoSeleccionado) return;
    setEditErrors({});
    setEditGuardando(true);
    try {
      const contenido = productoSeleccionado.unidadMedida === 'unidad'
        ? contenidoDesdeIngreso(editForm.contenido, editForm.unidadContenido)
        : { contenidoPorUnidad: 0, unidadContenido: null };
      await actualizarProductoGlobal(productoSeleccionado.id, {
        nombre:       editForm.nombre,
        categoria:    editForm.categoria,
        codigoBarra:  productoSeleccionado.codigoBarra,
        unidadMedida: productoSeleccionado.unidadMedida,
        vence:        editForm.vence !== false,
        ...contenido,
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
    backgroundColor: activa ? 'var(--c-btnBg, var(--color-texto))' : 'transparent',
    color: activa ? 'var(--c-btnText, #fff)' : 'var(--c-textSecondary, var(--color-texto-secundario))',
    border: '1px solid var(--c-border, var(--color-borde))',
    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  });

  const etiquetaOpcional = (
    <span style={{ color: 'var(--c-textSecondary, var(--color-texto-secundario))', fontWeight: 400 }}> (opcional)</span>
  );

  if (!visible) return null;

  return (
    <>
    <div className="inv-modal-overlay" onClick={handleClose}>
      <BarcodeScanner onScan={handleScan} enabled={escanerActivo} minLength={6} bloquearEnter />
      {usarCamara && (
        <EscanerCamara
          abierto={camaraAbierta}
          onDetectado={handleCamaraDetectada}
          onCerrar={() => setCamaraAbierta(false)}
        />
      )}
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

        <MensajeExito texto={mensajeExito} onCerrar={ocultarExito} />

        {/* ─── Selector de pestaña ─── */}
        <div className="inv-modal-row" style={{ gap: 8, marginBottom: 16 }}>
          <button type="button" onClick={() => handleCambiarTab('nuevo')} className="inv-modal-btn" style={estiloTab(tab === 'nuevo')}>
            <FiPlusCircle size={14} /> Nuevo
          </button>
          <button type="button" onClick={() => handleCambiarTab('editar')} className="inv-modal-btn" style={estiloTab(tab === 'editar')}>
            <FiClipboard size={14} /> Editar
          </button>
        </div>

        {/* ─── Paso 1: verificar código de barras ─── */}
        {tab === 'nuevo' && paso === 'codigo' && (
          <form className="inv-modal-scroll" onSubmit={handleVerificar}>
            <button
              type="button"
              onClick={handleEscanear}
              className="inv-modal-row"
              style={{
                width: '100%', gap: 10, justifyContent: 'center', padding: '16px 12px',
                border: '1.5px dashed var(--c-border, var(--color-borde))', borderRadius: 12,
                background: 'var(--c-surface2, transparent)', cursor: 'pointer', marginBottom: 8,
              }}
            >
              {usarCamara ? <FiCamera size={18} /> : <FiClipboard size={18} />}
              <span style={{ fontWeight: 600, fontSize: 13.5 }}>{usarCamara ? 'Escanear con la cámara' : 'Escanear código de barras'}</span>
            </button>
            <p className="inv-modal-hint-inline" style={{ textAlign: 'center', marginBottom: 12, display: 'block' }}>
              {usarCamara ? 'Apunta la cámara al código o ingrésalo manualmente abajo' : 'Usa la pistola lectora o ingresa el código manualmente abajo'}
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
                Código de barras <span style={{ color: 'var(--color-peligro)' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={errorCodigo ? { borderColor: 'var(--color-peligro)' } : undefined}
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
                    <p style={{ margin: 0, fontSize: 12, color: 'var(--c-textSecondary, var(--color-texto-secundario))' }}>
                      {productoExistente.nombre} · {productoExistente.categoria}
                    </p>
                    {productoExistente.codigoBarra !== codigoInput && (
                      <p style={{ margin: 0, fontSize: 12, color: 'var(--c-textSecondary, var(--color-texto-secundario))' }}>
                        Guardado con el código {productoExistente.codigoBarra}
                      </p>
                    )}
                  </div>
                </div>

                {onAbrirInventario && localesUsuario.length > 0 && estadosLocales === null && (
                  <p style={{ margin: 0, fontSize: 12, color: 'var(--c-textSecondary, var(--color-texto-secundario))' }}>
                    Revisando el estado en tus locales...
                  </p>
                )}

                {/* ─── Un solo local ─── */}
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

                {/* ─── Varios locales ─── */}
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
                            <p style={{ margin: 0, fontSize: 12, color: asignado ? 'var(--color-exito-texto)' : 'var(--c-textSecondary, var(--color-texto-secundario))' }}>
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

        {/* ─── Paso 2: formulario de datos del producto ─── */}
        {tab === 'nuevo' && paso === 'formulario' && (
          <form className="inv-modal-scroll" onSubmit={handleGuardar}>
            <button
              type="button"
              onClick={handleVolverACodigo}
              className="inv-modal-row"
              style={{ gap: 4, background: 'none', border: 'none', padding: 0, marginBottom: 12, cursor: 'pointer', color: 'var(--c-textSecondary, var(--color-texto-secundario))' }}
            >
              <FiChevronLeft size={16} /> Cambiar código
            </button>

            {avisoBusqueda && (
              <div
                className="inv-modal-row"
                style={{
                  gap: 10, padding: '10px 12px', borderRadius: 10, marginBottom: 12,
                  border: `1px solid ${['encontrado', 'granel'].includes(avisoBusqueda.tipo) ? 'var(--color-exito)' : '#F2C94C'}`,
                  background: ['encontrado', 'granel'].includes(avisoBusqueda.tipo) ? 'rgba(99, 153, 34, 0.10)' : 'rgba(242, 201, 76, 0.12)',
                }}
              >
                {['encontrado', 'granel'].includes(avisoBusqueda.tipo)
                  ? <FiCheckCircle size={16} color="var(--color-exito)" />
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
                  border: '1px solid var(--color-exito)', background: 'rgba(99, 153, 34, 0.10)',
                }}
              >
                <FiCheckCircle size={16} color="var(--color-exito)" />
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
                Nombre del producto <span style={{ color: 'var(--color-peligro)' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={errors.nombre ? { borderColor: 'var(--color-peligro)' } : undefined}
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
                Categoría <span style={{ color: 'var(--color-peligro)' }}>*</span>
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
                Unidad de medida <span style={{ color: 'var(--color-peligro)' }}>*</span>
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
              <label className="inv-modal-formlabel">¿Este producto vence?</label>
              <p className="inv-modal-hint-inline" style={{ marginBottom: 6, display: 'block' }}>
                Los productos que no vencen (lápices, cepillos, etc.) no piden fecha de vencimiento al reponer stock.
              </p>
              <div className="inv-modal-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {[{ v: true, l: 'Sí vence' }, { v: false, l: 'No vence' }].map((o) => (
                  <button
                    key={String(o.v)}
                    type="button"
                    onClick={() => setForm(prev => ({ ...prev, vence: o.v }))}
                    className={`inv-modal-dia-toggle ${form.vence === o.v ? 'inv-modal-dia-toggle-active' : ''}`}
                  >
                    {o.l}
                  </button>
                ))}
              </div>
            </div>

            {form.unidadMedida === 'unidad' && (
              <ContenidoPorUnidadInput
                variante="inv"
                valor={form.contenido}
                unidad={form.unidadContenido}
                disabled={guardando}
                error={errors.contenidoPorUnidad}
                onChange={({ valor, unidad }) => setForm(prev => ({ ...prev, contenido: valor, unidadContenido: unidad }))}
              />
            )}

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

        {/* ─── Pestaña Editar: lista ─── */}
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
                    border: '1.5px dashed var(--c-border, var(--color-borde))', borderRadius: 12,
                    background: 'var(--c-surface2, transparent)', cursor: 'pointer', marginBottom: 8,
                  }}
                >
                  {usarCamara ? <FiCamera size={18} /> : <FiClipboard size={18} />}
                  <span style={{ fontWeight: 600, fontSize: 13.5 }}>{usarCamara ? 'Escanear con la cámara' : 'Escanear código de barras'}</span>
                </button>
                <p className="inv-modal-hint-inline" style={{ textAlign: 'center', marginBottom: 12, display: 'block' }}>
                  {usarCamara ? 'Apunta la cámara al código o ingrésalo manualmente abajo' : 'Usa la pistola lectora o ingresa el código manualmente abajo'}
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
                <FiCheckCircle size={20} color="var(--color-exito)" />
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
                      border: '1px solid var(--c-border, var(--color-borde))', borderRadius: 10,
                      background: 'transparent', cursor: 'pointer', marginBottom: 8,
                    }}
                  >
                    <div className="inv-modal-row" style={{ gap: 10 }}>
                      <span className="inv-avatar-lg" style={{ width: 34, height: 34, fontSize: 13, ...(p.imagenUrl ? CONTENEDOR_FOTO : null) }}>
                        <ImagenConFallback url={p.imagenUrl} alt={p.nombre} fallback={getInitials(p.nombre)} style={FOTO_CUBRE} />
                      </span>
                      <div>
                        <p style={{ margin: 0, fontWeight: 600, fontSize: 13.5 }}>{p.nombre}</p>
                        <p style={{ margin: 0, fontSize: 12, color: 'var(--c-textSecondary, var(--color-texto-secundario))' }}>
                          {p.categoria} · {p.codigoBarra}
                        </p>
                      </div>
                    </div>
                    <FiChevronRight size={16} color="var(--c-textSecondary, var(--color-texto-secundario))" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ─── Pestaña Editar: formulario del producto seleccionado ─── */}
        {tab === 'editar' && productoSeleccionado && (
          <form className="inv-modal-scroll" onSubmit={handleGuardarEdicion}>
            <button
              type="button"
              onClick={handleVolverALista}
              className="inv-modal-row"
              style={{ gap: 4, background: 'none', border: 'none', padding: 0, marginBottom: 12, cursor: 'pointer', color: 'var(--c-textSecondary, var(--color-texto-secundario))' }}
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
                Nombre del producto <span style={{ color: 'var(--color-peligro)' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={editErrors.nombre ? { borderColor: 'var(--color-peligro)' } : undefined}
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
                Categoría <span style={{ color: 'var(--color-peligro)' }}>*</span>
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
              <label className="inv-modal-formlabel">¿Este producto vence?</label>
              <div className="inv-modal-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {[{ v: true, l: 'Sí vence' }, { v: false, l: 'No vence' }].map((o) => (
                  <button
                    key={String(o.v)}
                    type="button"
                    onClick={() => setEditForm(prev => ({ ...prev, vence: o.v }))}
                    className={`inv-modal-dia-toggle ${(editForm.vence !== false) === o.v ? 'inv-modal-dia-toggle-active' : ''}`}
                  >
                    {o.l}
                  </button>
                ))}
              </div>
            </div>

            {productoSeleccionado.unidadMedida === 'unidad' && (
              <ContenidoPorUnidadInput
                variante="inv"
                valor={editForm.contenido ?? ''}
                unidad={editForm.unidadContenido ?? 'g'}
                disabled={editGuardando}
                error={editErrors.contenidoPorUnidad}
                onChange={({ valor, unidad }) => setEditForm(prev => ({ ...prev, contenido: valor, unidadContenido: unidad }))}
              />
            )}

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

    {productoCreado && (
      <RegistroEnLocalesFlujo producto={productoCreado} onTerminar={() => setProductoCreado(null)} />
    )}
    </>
  );
}

// ─── Modal: Gestión de recetas globales (nodo global) ───
function limpiarCantidad(valor) {
  const soloNumeros = valor.replace(',', '.').replace(/[^0-9.]/g, '');
  const [entero, ...resto] = soloNumeros.split('.');
  return resto.length ? `${entero}.${resto.join('')}` : entero;
}

const EDIT_FORM_INIT = { nombre: '', ingredientes: [] };

export function ModalRecetaGlobal({ visible, onClose, onGuardado }) {
  const FORM_INIT = { nombre: '', ingredientes: [crearIngredienteVacio()] };

  const [tab, setTab] = useState('nuevo');
  const [mensajeExito, mostrarExito, ocultarExito] = useMensajeExito();
  const [recetasExistentes, setRecetasExistentes] = useState([]);

  // ─── Pestaña "Nueva" ───
  const [form, setForm]           = useState(FORM_INIT);
  const [errors, setErrors]       = useState({});
  const [guardando, setGuardando] = useState(false);
  const [confirmarCreacion, setConfirmarCreacion] = useState(false);

  // ─── Pestaña "Editar" ───
  const [recetaEditId, setRecetaEditId]   = useState(null);
  const [editForm, setEditForm]           = useState(EDIT_FORM_INIT);
  const [editErrors, setEditErrors]       = useState({});
  const [editGuardando, setEditGuardando] = useState(false);
  const [busquedaNombre, setBusquedaNombre] = useState('');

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

  // ─── Nueva ───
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
      mostrarExito('Producto elaborado creado correctamente');
    } catch (err) {
      setErrors(err?.errores ?? { general: 'No se pudo guardar el producto elaborado. Intenta nuevamente.' });
    } finally {
      setGuardando(false);
    }
  }

  // ─── Editar ───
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

  // Al cambiar la unidad se vacía la cantidad: "2 unidades" no puede quedar guardado como "2 g".
  // Si se vuelve a la unidad guardada, se recupera su cantidad.
  function handleEditUnidadChange(id, unidadMedida) {
    const guardado = (recetaSeleccionada?.ingredientes ?? []).find(ing => ing.id === id);
    const cantidad = guardado?.unidadMedida === unidadMedida ? String(guardado.cantidad ?? '') : '';
    setEditForm(prev => ({
      ...prev,
      ingredientes: prev.ingredientes.map(ing =>
        ing.id === id ? { ...ing, unidadMedida, cantidad } : ing
      ),
    }));
    setEditErrors(prev => ({ ...prev, ingredientesDetalle: undefined }));
  }

  async function handleGuardarEdicion(e) {
    e.preventDefault();
    if (!recetaEditId) return;
    setEditErrors({});

    if (existeNombreReceta(editForm.nombre, recetasExistentes, recetaEditId)) {
      setEditErrors({ nombre: 'Ya existe un producto elaborado con este nombre' });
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
      mostrarExito('Producto elaborado actualizado correctamente');
    } catch (err) {
      setEditErrors(err?.errores ?? { general: 'No se pudieron guardar los cambios. Intenta nuevamente.' });
    } finally {
      setEditGuardando(false);
    }
  }

  // ─── Navegación ───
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
    backgroundColor: activa ? 'var(--c-btnBg, var(--color-texto))' : 'transparent',
    color: activa ? 'var(--c-btnText, #fff)' : 'var(--c-textSecondary, var(--color-texto-secundario))',
    border: '1px solid var(--c-border, var(--color-borde))',
    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  });

  const etiquetaOpcional = (
    <span style={{ color: 'var(--c-textSecondary, var(--color-texto-secundario))', fontWeight: 400 }}> (opcional)</span>
  );

  return (
    <div className="inv-modal-overlay" onClick={handleClose}>
      <div className="inv-modal-sheet inv-modal-sheet-tall" onClick={(e) => e.stopPropagation()}>
        <div className="inv-modal-handle" />
        <div className="inv-modal-row-between" style={{ marginBottom: 6 }}>
          <h2 className="inv-modal-title">{tab === 'nuevo' ? 'Registrar producto elaborado' : 'Productos elaborados registrados'}</h2>
          <button type="button" className="inv-modal-close" onClick={handleClose} aria-label="Cerrar">
            <FiX size={20} />
          </button>
        </div>

        <p className="inv-modal-hint-inline" style={{ marginBottom: 14, display: 'block' }}>
          Plantilla única de ingredientes para todo el sistema. El precio, el estado y los
          productos de inventario se definen después, por cada local.
        </p>

        <MensajeExito texto={mensajeExito} onCerrar={ocultarExito} />

        {/* ─── Selector de pestaña ─── */}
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

        {/* ─── Pestaña Nueva ─── */}
        {tab === 'nuevo' && (
          <form className="inv-modal-scroll" onSubmit={handleGuardar}>
            {errors.general && <p className="inv-modal-errortext" style={{ marginBottom: 10 }}>{errors.general}</p>}

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Nombre del producto elaborado <span style={{ color: 'var(--color-peligro)' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={errors.nombre ? { borderColor: 'var(--color-peligro)' } : undefined}
                type="text"
                placeholder="Ej: Completo Italiano"
                value={form.nombre}
                onChange={(e) => handleNombreChange(e.target.value)}
              />
              {errors.nombre && <p className="inv-modal-errortext">{errors.nombre}</p>}
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">Imagen del producto elaborado{etiquetaOpcional}</label>
              <SelectorImagen
                archivo={imagenNueva}
                onChange={setImagenNueva}
                error={errors.imagen}
                disabled={guardando}
              />
            </div>

            <div className="inv-modal-row-between" style={{ marginTop: 10, marginBottom: 8 }}>
              <label className="inv-modal-formlabel" style={{ margin: 0 }}>
                Ingredientes <span style={{ color: 'var(--color-peligro)' }}>*</span>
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
                    border: '1px solid var(--c-border, var(--color-borde))', borderRadius: 10,
                    padding: '12px', marginBottom: 10,
                  }}
                >
                  <div className="inv-modal-row-between" style={{ marginBottom: 8 }}>
                    <span style={{ fontWeight: 600, fontSize: 12.5, color: 'var(--c-textSecondary, var(--color-texto-secundario))' }}>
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
                      style={erroresIng.nombre ? { borderColor: 'var(--color-peligro)' } : undefined}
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
                        style={erroresIng.cantidad ? { borderColor: 'var(--color-peligro)' } : undefined}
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
                        style={erroresIng.unidadMedida ? { borderColor: 'var(--color-peligro)' } : undefined}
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
                      style={erroresIng.equivalencia ? { borderColor: 'var(--color-peligro)' } : undefined}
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
                {guardando ? 'Guardando...' : 'Guardar producto elaborado'}
              </button>
            </div>
          </form>
        )}

        {/* ─── Pestaña Editar: lista ─── */}
        {tab === 'editar' && !recetaSeleccionada && (
          <div className="inv-modal-scroll">
            {recetasOrdenadas.length > 0 && (
              <div className="inv-modal-formgroup" style={{ marginBottom: 12 }}>
                <label className="inv-modal-formlabel">Buscar producto elaborado por nombre</label>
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
                <FiCheckCircle size={20} color="var(--color-exito)" />
                <span>Aún no hay productos elaborados registrados</span>
              </div>
            ) : recetasFiltradas.length === 0 ? (
              <div className="inv-modal-recom-empty">
                <FiAlertTriangle size={20} color="#8A6D1D" />
                <span>No hay productos elaborados con ese nombre</span>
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
                        border: '1px solid var(--c-border, var(--color-borde))', borderRadius: 10,
                        background: 'transparent', cursor: 'pointer', marginBottom: 8,
                      }}
                    >
                      <div className="inv-modal-row" style={{ gap: 10 }}>
                        <span className="inv-avatar-lg" style={{ width: 34, height: 34, fontSize: 13, ...(r.imagenUrl ? CONTENEDOR_FOTO : null) }}>
                          <ImagenConFallback url={r.imagenUrl} alt={r.nombre} fallback={getInitials(r.nombre)} style={FOTO_CUBRE} />
                        </span>
                        <div>
                          <p style={{ margin: 0, fontWeight: 600, fontSize: 13.5 }}>{r.nombre}</p>
                          <p style={{ margin: 0, fontSize: 12, color: 'var(--c-textSecondary, var(--color-texto-secundario))' }}>
                            {cantidadIngredientes} {cantidadIngredientes === 1 ? 'ingrediente' : 'ingredientes'}
                          </p>
                        </div>
                      </div>
                      <FiChevronRight size={16} color="var(--c-textSecondary, var(--color-texto-secundario))" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ─── Pestaña Editar: formulario de la receta seleccionada ─── */}
        {tab === 'editar' && recetaSeleccionada && (
          <form className="inv-modal-scroll" onSubmit={handleGuardarEdicion}>
            <button
              type="button"
              onClick={handleVolverALista}
              className="inv-modal-row"
              style={{ gap: 4, background: 'none', border: 'none', padding: 0, marginBottom: 12, cursor: 'pointer', color: 'var(--c-textSecondary, var(--color-texto-secundario))' }}
            >
              <FiChevronLeft size={16} /> Volver a la lista
            </button>

            {editErrors.general && <p className="inv-modal-errortext" style={{ marginBottom: 10 }}>{editErrors.general}</p>}

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">
                Nombre del producto elaborado <span style={{ color: 'var(--color-peligro)' }}>*</span>
              </label>
              <input
                className="inv-modal-input"
                style={editErrors.nombre ? { borderColor: 'var(--color-peligro)' } : undefined}
                type="text"
                value={editForm.nombre}
                onChange={(e) => handleEditNombreChange(e.target.value)}
              />
              {editErrors.nombre && <p className="inv-modal-errortext">{editErrors.nombre}</p>}
            </div>

            <div className="inv-modal-formgroup">
              <label className="inv-modal-formlabel">Imagen del producto elaborado{etiquetaOpcional}</label>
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
              Se puede modificar la cantidad, la unidad y la equivalencia de cada ingrediente.
            </p>
            {editErrors.ingredientes && <p className="inv-modal-errortext" style={{ marginBottom: 8 }}>{editErrors.ingredientes}</p>}

            {editForm.ingredientes.map((ingrediente, index) => {
              const erroresIng = erroresIngredientesEdit[index] ?? {};
              const unidadGuardada = (recetaSeleccionada.ingredientes ?? [])
                .find(ing => ing.id === ingrediente.id)?.unidadMedida;
              return (
                <div
                  key={ingrediente.id}
                  style={{
                    border: '1px solid var(--c-border, var(--color-borde))', borderRadius: 10,
                    padding: '12px', marginBottom: 10,
                  }}
                >
                  <span style={{ display: 'block', fontWeight: 600, fontSize: 12.5, marginBottom: 8, color: 'var(--c-textSecondary, var(--color-texto-secundario))' }}>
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
                        style={erroresIng.cantidad ? { borderColor: 'var(--color-peligro)' } : undefined}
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
                      <select
                        className="inv-modal-input"
                        style={erroresIng.unidadMedida ? { borderColor: 'var(--color-peligro)' } : undefined}
                        aria-label={`Unidad de ${ingrediente.nombre}`}
                        value={ingrediente.unidadMedida}
                        disabled={editGuardando}
                        onChange={(e) => handleEditUnidadChange(ingrediente.id, e.target.value)}
                      >
                        {UNIDADES_MEDIDA_RECETA.map(u => (
                          <option key={u.value} value={u.value}>{u.label}</option>
                        ))}
                      </select>
                      {erroresIng.unidadMedida && <p className="inv-modal-errortext">{erroresIng.unidadMedida}</p>}
                    </div>
                  </div>

                  {ingrediente.unidadMedida !== unidadGuardada && (
                    <p className="inv-modal-hint-inline" style={{ marginBottom: 8, display: 'block', color: '#8A6D1D' }}>
                      {ingrediente.unidadMedida === 'unidad'
                        ? 'Escribe cuántas unidades lleva. Si el producto viene en paquete, indica en su "contenido por unidad" cuántas ud trae.'
                        : `Escribe la cantidad en ${ingrediente.unidadMedida}. Si el producto se guarda por unidad, indica en su "contenido por unidad" cuántos ${ingrediente.unidadMedida} trae; si no, el stock se descontará mal.`}
                    </p>
                  )}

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
                {editGuardando ? 'Guardando...' : 'Actualizar producto elaborado'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* ─── Confirmación antes de crear la receta ─── */}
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
              border: '1px solid var(--c-border, var(--color-borde))',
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
              Solo podrás editar el nombre del producto elaborado, y la cantidad, la unidad y la equivalencia de cada ingrediente.
            </p>
            <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--c-textSecondary, var(--color-texto-secundario))' }}>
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
                Sí, crear producto elaborado
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}