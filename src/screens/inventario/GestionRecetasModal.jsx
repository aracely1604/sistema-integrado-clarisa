import { useState, useEffect } from 'react';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../controllers/AuthContext';
import SessionWarningBanner from '../../controllers/SessionWarningBanner';
import useScrollInfinito, { RETARDO_CARGA_MS } from '../../components/useScrollInfinito';
import usePrecargaImagenes from '../../components/usePrecargaImagenes';
import MarcaCargaMas from '../../components/MarcaCargaMas';
import ImagenConFallback, { FOTO_CUBRE, CONTENEDOR_FOTO } from '../../components/ImagenConFallback';
import AvisoCentral, { useAviso } from '../../components/AvisoCentral';
import { FormAsignacionReceta, SelectorRecetaGlobal, DetalleContenido, DetalleModal } from './GestionRecetasForms';
import {
  suscribirRecetasConEstadoLocal, suscribirProductosLocalEnriquecidos,
  guardarAsignacionReceta, toggleActivoRecetaLocal,
} from '../../controllers/RecetaLocalControl';
import { guardarCambiosAsignacionReceta } from '../../controllers/HistorialRecetaControl';
import { crearAsignacionVacia, clonarAsignacionParaEditar, calcularProduccionEstimada } from '../../models/RecetaLocalModel';
import '../../css/GestionRecetas.css';

// ─── Constantes y utilidades ───
const DESKTOP_BREAKPOINT = 768;

function useWindowWidth() {
  const [width, setWidth] = useState(window.innerWidth);

  // ─── Carga de datos ───
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return width;
}

// ─── Píldora "N preparables" (verde / rojo según haya stock) ───
function PillPreparables({ cantidad, incompleta = false }) {
  if (incompleta) return <span className="rec-pill warn">Incompleta</span>;
  return (
    <span className={`rec-pill ${cantidad > 0 ? 'ok' : 'bad'}`}>
      {cantidad} {cantidad === 1 ? 'preparable' : 'preparables'}
    </span>
  );
}

// ─── Tarjeta de receta (vista lista) ───
function TarjetaReceta({ item, productosLocal, isSelected, onClick }) {
  const { receta, asignacion } = item;
  const estimacion = calcularProduccionEstimada(receta, asignacion, productosLocal);
  return (
    <button
      className={`rec-card${isSelected ? ' selected' : ''}${!asignacion.activo ? ' inactiva' : ''}`}
      onClick={onClick}
    >
      <div className="rec-card-icon" style={receta.imagenUrl ? CONTENEDOR_FOTO : undefined}>
        <ImagenConFallback url={receta.imagenUrl} alt={receta.nombre} fallback="🍽️" style={FOTO_CUBRE} />
      </div>
      <div className="rec-card-info">
        <div className="rec-card-nombre">{receta.nombre}</div>
        <div className="rec-card-sub">
          {receta.ingredientes.length} ingredientes
          <span className="rec-dot">·</span>
          ${Number(asignacion.precioVenta).toLocaleString('es-CL')}
        </div>
        {estimacion.incompleta && (
          <div className="rec-card-sub rec-card-incompleta">
            Sin producto activo: {estimacion.faltantes.map((f) => f.nombreIngrediente).join(', ')}
          </div>
        )}
        {!asignacion.activo && <div className="rec-pill mute" style={{ marginTop: 4 }}>Desactivada</div>}
      </div>
      <div className="rec-card-right">
        <PillPreparables cantidad={estimacion.cantidadPreparable} incompleta={estimacion.incompleta} />
      </div>
    </button>
  );
}

// ─── Tarjeta de receta (vista cuadrícula) ───
function TarjetaRecetaGrid({ item, productosLocal, onClick, selected = false }) {
  const { receta, asignacion } = item;
  const estimacion = calcularProduccionEstimada(receta, asignacion, productosLocal);
  return (
    <button
      className={`rec-grid-card${!asignacion.activo ? ' inactiva' : ''}${selected ? ' selected' : ''}`}
      onClick={onClick}
    >
      <div className="rec-grid-img-wrap" style={receta.imagenUrl ? CONTENEDOR_FOTO : undefined}>
        <ImagenConFallback
          url={receta.imagenUrl}
          alt={receta.nombre}
          fallback={<span className="rec-grid-img-fallback">🍽️</span>}
          style={FOTO_CUBRE}
        />
      </div>
      <span className="rec-grid-name">{receta.nombre}</span>
      <PillPreparables cantidad={estimacion.cantidadPreparable} incompleta={estimacion.incompleta} />
    </button>
  );
}

// ─── Componente principal ───
export default function GestionRecetasModal({ onClose, local, localLabel }) {
  const { colors, isDark, toggle } = useTheme();
  const { usuario } = useAuth();
  const width = useWindowWidth();
  const { aviso, mostrar: mostrarAviso, cerrar: cerrarAviso } = useAviso();
  const isDesktop = width >= DESKTOP_BREAKPOINT;

  // ─── Estado ───
  const [recetasConEstado, setRecetasConEstado] = useState([]);
  const [productosLocal, setProductosLocal] = useState([]);
  const [cargando, setCargando] = useState(true);

  const [recetaActual, setRecetaActual] = useState(null);
  const [busqueda, setBusqueda] = useState('');
  const [modalDetalle, setModalDetalle] = useState(false);
  const [vista, setVista] = useState('list');

  // ─── Flujo "+ Nueva receta" ───
  const [modalNueva, setModalNueva] = useState(false);
  const [pasoNueva, setPasoNueva] = useState('seleccion');
  const [busquedaNueva, setBusquedaNueva] = useState('');
  const [recetaNuevaSeleccionada, setRecetaNuevaSeleccionada] = useState(null);

  const [asignacionForm, setAsignacionForm] = useState(null);
  const [erroresForm, setErroresForm] = useState({});
  const [guardandoForm, setGuardandoForm] = useState(false);

  useEffect(() => {
    const onKeyDown = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  // En vivo y compartido: reabrir el modal no vuelve a leer todas las recetas
  useEffect(() => {
    setCargando(true);
    const unsubscribe = suscribirRecetasConEstadoLocal(
      local,
      (conEstado) => { setRecetasConEstado(conEstado); setCargando(false); },
      () => { setRecetasConEstado([]); setCargando(false); },
    );
    return () => unsubscribe?.();
  }, [local]);

  useEffect(() => {
    const unsubscribe = suscribirProductosLocalEnriquecidos(local, setProductosLocal);
    return () => unsubscribe?.();
  }, [local]);

  // ─── Recetas asignadas y sin asignar ───
  const recetasAsignadas = recetasConEstado.filter((item) => item.asignacion);
  const recetasSinAsignar = recetasConEstado.filter((item) => !item.asignacion).map((item) => item.receta);

  // ─── Navegación: detalle de una receta ya asignada ───
  function abrirDetalle(item) {
    setRecetaActual(item);
    if (!isDesktop) setModalDetalle(true);
  }

  // ─── Navegación: flujo "+ Nueva receta" ───
  function abrirNueva() {
    setBusquedaNueva('');
    setRecetaNuevaSeleccionada(null);
    setPasoNueva('seleccion');
    setModalNueva(true);
  }

  function handleSeleccionarRecetaNueva(receta) {
    setRecetaNuevaSeleccionada(receta);
    setAsignacionForm(crearAsignacionVacia(receta));
    setErroresForm({});
    setPasoNueva('formulario');
  }

  function cerrarModalNueva() {
    setModalNueva(false);
    setPasoNueva('seleccion');
    setRecetaNuevaSeleccionada(null);
  }

  // ─── Guardar asignación de receta nueva ───
  async function guardarAsignacion() {
    setErroresForm({});
    setGuardandoForm(true);
    try {
      const guardada = await guardarAsignacionReceta(local, asignacionForm);
      setRecetasConEstado(prev => prev.map(item =>
        item.receta.id === guardada.id ? { ...item, asignacion: guardada } : item
      ));
      setRecetaActual({ receta: recetaNuevaSeleccionada, asignacion: guardada });
      const nombreAsignado = recetaNuevaSeleccionada?.nombre;
      cerrarModalNueva();
      mostrarAviso(`${nombreAsignado ? `“${nombreAsignado}”` : 'El producto elaborado'} se asignó correctamente.`, 'exito', 'Asignación guardada');
    } catch (err) {
      setErroresForm(err?.errores ?? { general: 'No se pudo guardar la asignación. Intenta nuevamente.' });
    } finally {
      setGuardandoForm(false);
    }
  }

  // ─── Guardar cambios desde el detalle ───
  async function guardarCambiosDetalle({ precio, ingredientes }) {
    if (!recetaActual?.asignacion) throw new Error('Este producto elaborado todavía no tiene productos asignados.');
    const { receta, asignacion } = recetaActual;

    if (precio !== undefined) {
      const precioNum = Number(precio);
      if (isNaN(precioNum) || precioNum <= 0) throw new Error('Revisa el precio de venta');
    }

    const base = clonarAsignacionParaEditar(asignacion, receta);
    const asignacionNueva = {
      ...base,
      precioVenta: precio !== undefined ? precio : base.precioVenta,
      ingredientes: base.ingredientes.map((a) => {
        const cambio = ingredientes?.find((c) => c.idIngredienteGlobal === a.idIngredienteGlobal);
        return cambio ? { ...a, idProductoLocal: cambio.idProductoLocal } : a;
      }),
    };

    try {
      const { guardada } = await guardarCambiosAsignacionReceta({
        local, receta, asignacionAnterior: asignacion, asignacionNueva, productosLocal, usuario,
      });
      setRecetasConEstado(prev => prev.map(item =>
        item.receta.id === receta.id ? { ...item, asignacion: guardada } : item
      ));
      setRecetaActual(prev => (prev?.receta.id === receta.id ? { ...prev, asignacion: guardada } : prev));
    } catch (err) {
      const primerError = err?.errores
        ? Object.values(err.errores).flat().filter(Boolean)[0]
        : null;
      throw new Error(primerError ?? 'No se pudo guardar. Intenta nuevamente.');
    }
  }

  async function manejarToggleActiva() {
    if (!recetaActual?.asignacion) return;
    const idReceta = recetaActual.receta.id;
    const nuevoActivo = !recetaActual.asignacion.activo;
    try {
      await toggleActivoRecetaLocal(local, idReceta, nuevoActivo);
      setRecetasConEstado(prev => prev.map(item =>
        item.receta.id === idReceta ? { ...item, asignacion: { ...item.asignacion, activo: nuevoActivo } } : item
      ));
      setRecetaActual(prev => ({ ...prev, asignacion: { ...prev.asignacion, activo: nuevoActivo } }));
    } catch (err) {
      mostrarAviso('No se pudo actualizar el estado. Intenta nuevamente.', 'error');
    }
  }

  // ─── Filtrado (solo sobre las ya asignadas) ───
  const recetasFiltradas = recetasAsignadas.filter((item) =>
    item.receta.nombre.toLowerCase().includes(busqueda.toLowerCase())
  );

  // Se muestran 12 tarjetas y, al seguir bajando, se cargan otras 12
  const { cantidad: cantidadVisible, hayMas, sentinelRef } = useScrollInfinito(
    recetasFiltradas.length, 12, [busqueda, vista], RETARDO_CARGA_MS,
  );
  const recetasVisibles = recetasFiltradas.slice(0, cantidadVisible);
  usePrecargaImagenes(recetasFiltradas.map(({ receta }) => receta.imagenUrl), cantidadVisible);
  const marcaCargaMas = hayMas && <MarcaCargaMas sentinelRef={sentinelRef} texto="Cargando más productos elaborados…" />;

  // ─── Variables CSS de tema ───
  const themeVars = {
    '--rec-bg': colors.bg,
    '--rec-surface': colors.surface,
    '--rec-surface2': colors.surface2,
    '--rec-border': colors.border,
    '--rec-text-primary': colors.textPrimary,
    '--rec-text-secondary': colors.textSecondary,
    '--rec-placeholder': colors.placeholder,
    '--rec-btn-bg': colors.btnBg,
    '--rec-btn-text': colors.btnText,
    '--rec-accent-text': colors.accentText,
  };

  return (
    <div className="rec-overlay" style={themeVars}>
      <SessionWarningBanner />
      <AvisoCentral aviso={aviso} onAceptar={cerrarAviso} />

      {/* ─── Header ─── */}
      <div className="rec-topbar">
        <div className="rec-topbar-row">
          <div>
            <p className="rec-topbar-title">Asignación de ingredientes</p>
            <p className="rec-topbar-sub">
              {recetasFiltradas.length} productos elaborados{localLabel ? ` · ${localLabel}` : ''}
            </p>
          </div>
          <div className="rec-topbar-actions">
            <button className="rec-close-btn" onClick={onClose} aria-label="Cerrar">✕</button>
          </div>
        </div>
      </div>

      {/* ─── Buscador ─── */}
      <div className="rec-search-wrap">
        <div className="rec-search-row">
          <input
            className="rec-search-input"
            placeholder="Buscar producto elaborado..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
          />
          {busqueda.length > 0 && (
            <button className="rec-search-clear-btn" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda">✕</button>
          )}
        </div>
      </div>

      {/* ─── Toggle de vista ─── */}
      <div className="rec-categorias-wrap">
        <div className="rec-categorias-row">
          <div className="rec-view-toggle">
            <button
              className={`rec-view-toggle-btn${vista === 'list' ? ' active' : ''}`}
              onClick={() => setVista('list')}
              aria-label="Ver en lista"
              title="Ver en lista"
            >
              ☰
            </button>
            <button
              className={`rec-view-toggle-btn${vista === 'grid' ? ' active' : ''}`}
              onClick={() => setVista('grid')}
              aria-label="Ver en cuadrícula"
              title="Ver en cuadrícula"
            >
              ▦
            </button>
          </div>
        </div>
      </div>

      {/* ─── Layout desktop / móvil ─── */}
      {cargando ? (
        <p style={{ padding: 16, fontSize: 13, color: 'var(--rec-text-secondary, var(--color-texto-secundario))' }}>Cargando productos elaborados...</p>
      ) : isDesktop ? (
        <div className="rec-master-detail">
          <div className={`rec-master-panel${recetaActual ? ' has-selection' : ''}`}>
            {vista === 'grid' ? (
              <div className="rec-grid">
                {recetasVisibles.map((item) => (
                  <TarjetaRecetaGrid key={item.receta.id} item={item} productosLocal={productosLocal} selected={recetaActual?.receta.id === item.receta.id} onClick={() => abrirDetalle(item)} />
                ))}
                {marcaCargaMas}
              </div>
            ) : (
              <div className="rec-list">
                {recetasVisibles.map((item) => (
                  <TarjetaReceta
                    key={item.receta.id}
                    item={item}
                    productosLocal={productosLocal}
                    isSelected={recetaActual?.receta.id === item.receta.id}
                    onClick={() => abrirDetalle(item)}
                  />
                ))}
                {marcaCargaMas}
              </div>
            )}
            <div className="rec-fab-row">
              <button className="rec-fab" onClick={abrirNueva}>+ Nuevo producto elaborado</button>
            </div>
          </div>

          <div className={`rec-detail-panel${recetaActual ? ' has-selection' : ''}`}>
            {recetaActual ? (
              <>
                <div className="rec-sheet-header">
                  <span className="rec-sheet-title">{recetaActual.receta.nombre}</span>
                </div>
                <DetalleContenido
                  receta={recetaActual.receta}
                  asignacion={recetaActual.asignacion}
                  productosLocal={productosLocal}
                  local={local}
                  onGuardarCambios={guardarCambiosDetalle}
                  onToggleActiva={manejarToggleActiva}
                />
              </>
            ) : (
              <div className="rec-detail-empty">
                <div className="rec-detail-empty-text">Selecciona un producto elaborado para ver su detalle</div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          {vista === 'grid' ? (
            <div className="rec-grid">
              {recetasVisibles.map((item) => (
                <TarjetaRecetaGrid key={item.receta.id} item={item} productosLocal={productosLocal} onClick={() => abrirDetalle(item)} />
              ))}
              {marcaCargaMas}
            </div>
          ) : (
            <div className="rec-list">
              {recetasVisibles.map((item) => (
                <TarjetaReceta key={item.receta.id} item={item} productosLocal={productosLocal} isSelected={false} onClick={() => abrirDetalle(item)} />
              ))}
              {marcaCargaMas}
            </div>
          )}
          <div className="rec-fab-row">
            <button className="rec-fab" onClick={abrirNueva}>+ Nuevo producto elaborado</button>
          </div>
        </div>
      )}

      {/* ─── Modal detalle (solo móvil) ─── */}
      <DetalleModal
        isDesktop={isDesktop}
        visible={modalDetalle}
        receta={recetaActual?.receta}
        asignacion={recetaActual?.asignacion}
        productosLocal={productosLocal}
        local={local}
        onClose={() => setModalDetalle(false)}
        onGuardarCambios={guardarCambiosDetalle}
        onToggleActiva={manejarToggleActiva}
      />

      {/* ─── Flujo "+ Nueva receta": paso 1 ─── */}
      <SelectorRecetaGlobal
        visible={modalNueva && pasoNueva === 'seleccion'}
        isDesktop={isDesktop}
        recetas={recetasSinAsignar}
        busqueda={busquedaNueva}
        setBusqueda={setBusquedaNueva}
        onSeleccionar={handleSeleccionarRecetaNueva}
        onCerrar={cerrarModalNueva}
      />

      {/* ─── Flujo "+ Nueva receta": paso 2 ─── */}
      {asignacionForm && (
        <FormAsignacionReceta
          visible={modalNueva && pasoNueva === 'formulario'}
          isDesktop={isDesktop}
          recetaGlobal={recetaNuevaSeleccionada}
          productosLocal={productosLocal}
          asignacion={asignacionForm}
          setAsignacion={setAsignacionForm}
          errores={erroresForm}
          onGuardar={guardarAsignacion}
          onCerrar={cerrarModalNueva}
          guardando={guardandoForm}
        />
      )}

    </div>
  );
}