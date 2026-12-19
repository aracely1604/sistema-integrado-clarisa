import { useState, useEffect, useMemo, useRef } from 'react';
import { useCategorias } from '../../controllers/useCategorias';
import useScrollInfinito, { RETARDO_CARGA_MS } from '../../components/useScrollInfinito';
import MarcaCargaMas from '../../components/MarcaCargaMas';
import ImagenConFallback, { FOTO_CUBRE, CONTENEDOR_FOTO } from '../../components/ImagenConFallback';
import usePrecargaImagenes from '../../components/usePrecargaImagenes';
import BarcodeScanner from '../../components/BarcodeScanner';
import { normalizarCodigo } from './codigoBarraUtils';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../controllers/AuthContext';
import SessionWarningBanner from '../../controllers/SessionWarningBanner';
import {
  CATEGORIAS,
  getStockStatus, formatStock, unidadBaseDesdeUnidadMedida,
  convertirACantidadBase, etiquetaUnidadIngreso,
  convertirValorUnitarioABase,
} from './gestionProductosData';
import {
  FiltroPickerModal, DetalleContenido, DetalleModal,
  ActualizarStockModal, RegistrarModal, TransferirModal, AvisoFlotante,
} from './GestionProductosForms';
import {
  obtenerProductoPorCodigoBarra, suscribirProductosGlobales,
} from '../../controllers/ProductoControl';
import {
  crearProductoEnLocal, obtenerProductoLocal, suscribirProductosLocal,
  actualizarProductoLocal, cambiarEstadoProductoLocal, cambiarOfertaActivaProductoLocal, cambiarUsoRecetaProductoLocal, cambiarVentaProductoLocal,
  transferirProductoEntreLocales, registrarMovimientoStock, sincronizarProveedoresDeProducto,
} from '../../controllers/LocalProductoControl';
import { contenidoEfectivo } from '../../models/UnidadesMedidaModel';
import { suscribirProveedoresPorLocal } from '../../controllers/ProveedorControl';
import { suscribirUltimaReposicionProducto, suscribirUltimoProveedorPorProducto } from '../../controllers/HistorialStockControl';
import { nombreProveedor } from '../../models/ProveedorModel';
import { diasHastaVencimiento, formatFechaVencimiento } from './VencimientoUtils';
import { DIAS_VENCIMIENTO_MAX } from './inventarioHelpers';
import { LOCAL_LABELS, LOCALES_LIST } from './inventarioData';
import { FiPackage } from 'react-icons/fi';
import '../../css/GestionProductos.css';

// ─── Constantes y utilidades ───
const DESKTOP_BREAKPOINT = 768;

const SIN_PROVEEDOR = '__sin_proveedor__';
const ESTADO_SIN_STOCK = 'sin_stock';
const ESTADO_INACTIVO  = 'inactivo';
const OPCIONES_ESTADO = [
  { value: ESTADO_SIN_STOCK, label: 'Sin stock' },
  { value: ESTADO_INACTIVO,  label: 'Inactivo' },
];

function useWindowWidth() {
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return width;
}

// ─── Tarjeta de producto ───
function TarjetaProducto({ item, onClick, selected = false }) {
  const status = getStockStatus(item.stock, item.minimo);

  return (
    <button className={`gp-card${!item.activo ? ' inactivo' : ''}${selected ? ' selected' : ''}`} onClick={onClick}>
      <div className="gp-card-icon" style={item.imagenUrl ? CONTENEDOR_FOTO : undefined}>
        <ImagenConFallback url={item.imagenUrl} alt={item.nombre} fallback={<FiPackage size={17} />} style={FOTO_CUBRE} />
      </div>
      <div className="gp-card-info">
        <div className="gp-card-nombre">{item.nombre}</div>
        <div className="gp-card-codigo">{item.codigo}</div>
        {item.activo ? (
          <div className={`gp-badge gp-badge-${status}`}>
            {status === 'ok' ? 'Disponible' : status === 'low' ? 'Stock bajo' : 'Sin stock'}
          </div>
        ) : (
          <div className="gp-badge gp-badge-inactive">Inactivo</div>
        )}
      </div>
      {item.ofertaActiva && (
        <div className="gp-card-right">
          <span className="gp-offer-tag">OFERTA</span>
        </div>
      )}
    </button>
  );
}

function TarjetaProductoGrid({ item, onClick, selected = false }) {
  return (
    <button className={`gp-grid-card${!item.activo ? ' inactivo' : ''}${selected ? ' selected' : ''}`} onClick={onClick}>
      <div className="gp-grid-img-wrap">
        {item.ofertaActiva && <span className="gp-offer-tag gp-offer-tag-grid">OFERTA</span>}
        <ImagenConFallback
          url={item.imagenUrl}
          alt={item.nombre}
          fallback={<span className="gp-grid-img-fallback"><FiPackage size={26} /></span>}
          style={FOTO_CUBRE}
        />
      </div>
      <span className="gp-grid-name">{item.nombre}</span>
    </button>
  );
}

// ─── Componente principal ───
export default function GestionProductosModal({
  onClose, local, localLabel, autoAbrirRegistro = false, autoAbrirStock = false, codigoInicial = '',
}) {
  const { colors, isDark, toggle } = useTheme();
  const { usuario } = useAuth();
  const width = useWindowWidth();
  const isDesktop = width >= DESKTOP_BREAKPOINT;
  const categorias = useCategorias(CATEGORIAS);

  // ─── Productos EN TIEMPO REAL ───
  const [productosLocalRaw, setProductosLocalRaw] = useState([]);
  const [cargandoProductos, setCargandoProductos] = useState(true);
  const [busqueda, setBusqueda] = useState('');
  const [filtroCategoria, setFiltroCategoria] = useState(null);
  const [filtroProveedor, setFiltroProveedor] = useState(null);
  const [filtroEstado, setFiltroEstado] = useState(null);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [vista, setVista] = useState('list');
  const buscadorRef = useRef(null);

  const [modalDetalle, setModalDetalle] = useState(false);
  const [modalActualizar, setModalActualizar] = useState(false);
  const [modalRegistrar, setModalRegistrar] = useState(false);
  const [modalTransferir, setModalTransferir] = useState(false);

  const [aviso, setAviso] = useState(null);
  const mostrarAviso = (texto, tipo = 'exito', titulo) => setAviso({ texto, tipo, titulo });

  const [productoActual, setProductoActual] = useState(null);

  const [updCodigo, setUpdCodigo] = useState('');
  const [updCantidad, setUpdCantidad] = useState('');
  const [updTipoMovimiento, setUpdTipoMovimiento] = useState('');
  const [updProveedorId, setUpdProveedorId] = useState('');
  const [updFechaVencimiento, setUpdFechaVencimiento] = useState('');
  const [updValorTotal, setUpdValorTotal] = useState('');
  const [updLocalDestino, setUpdLocalDestino] = useState('');
  const [updGuardando, setUpdGuardando] = useState(false);
  const [updErrors, setUpdErrors] = useState({});

  const [proveedoresLocal, setProveedoresLocal] = useState([]);
  const [ultimoProveedorPorProducto, setUltimoProveedorPorProducto] = useState(() => new Map());
  const [ultimoProveedorCargado, setUltimoProveedorCargado] = useState(false);

  const [transCantidad, setTransCantidad] = useState('');
  const [transLocal, setTransLocal] = useState('');
  const [transValorTotal, setTransValorTotal] = useState('');
  const [transGuardando, setTransGuardando] = useState(false);
  const [transErrors, setTransErrors] = useState({});

  const [regCodigo, setRegCodigo] = useState('');
  const [regBuscando, setRegBuscando] = useState(false);
  const [regErrorBusqueda, setRegErrorBusqueda] = useState('');
  const [regProductoGlobal, setRegProductoGlobal] = useState(null);
  const [productosGlobales, setProductosGlobales] = useState([]);
  const [regStockMinimo, setRegStockMinimo] = useState('');
  const [regPrecioVenta, setRegPrecioVenta] = useState('');
  const [regPrecioOferta, setRegPrecioOferta] = useState('');
  const [regUsoReceta, setRegUsoReceta] = useState(false);
  const [regVenta, setRegVenta] = useState(false);
  const [regGuardando, setRegGuardando] = useState(false);
  const [regErrors, setRegErrors] = useState({});

  useEffect(() => {
    const unsubscribe = suscribirProductosGlobales(setProductosGlobales);
    return () => unsubscribe?.();
  }, []);

  useEffect(() => {
    const unsubscribe = suscribirProveedoresPorLocal(local, setProveedoresLocal);
    return () => unsubscribe?.();
  }, [local]);

  // El último proveedor solo sirve para el filtro por proveedor: se lee únicamente cuando ese filtro está activo
  const usaFiltroProveedor = Boolean(filtroProveedor);
  useEffect(() => {
    setUltimoProveedorPorProducto(new Map());
    setUltimoProveedorCargado(false);
    if (!usaFiltroProveedor) return undefined;
    const unsubscribe = suscribirUltimoProveedorPorProducto(local, (mapa) => {
      setUltimoProveedorPorProducto(mapa);
      setUltimoProveedorCargado(true);
    });
    return () => unsubscribe?.();
  }, [local, usaFiltroProveedor]);

  useEffect(() => {
    setCargandoProductos(true);
    const unsubscribe = suscribirProductosLocal(local, (lista) => {
      setProductosLocalRaw(lista);
      setCargandoProductos(false);
    });
    return () => unsubscribe?.();
  }, [local]);

  const globalesPorId = useMemo(
    () => new Map(productosGlobales.map((p) => [p.id, p])),
    [productosGlobales]
  );

  const productos = useMemo(() => productosLocalRaw.map((lp) => {
    const global = globalesPorId.get(lp.idProducto);
    return {
      id: lp.idProducto,
      nombre: global?.nombre ?? 'Producto sin datos en catálogo global',
      codigo: global?.codigoBarra ?? '',
      categoria: global?.categoria ?? '',
      unidadMedida: global?.unidadMedida ?? 'unidad',
      vence: global?.vence !== false,
      idUltimoProveedor: ultimoProveedorPorProducto.get(lp.idProducto) ?? null,
      precio: lp.precioVenta,
      stock: lp.stockActual,
      stockActual: lp.stockActual,
      minimo: lp.stockMinimo,
      unidad: unidadBaseDesdeUnidadMedida(global?.unidadMedida),
      activo: lp.activo,
      oferta: lp.oferta,
      ofertaActiva: lp.ofertaActiva,
      usoReceta: lp.usoReceta,
      venta: lp.venta,
      ...contenidoEfectivo(global, lp),
      idsProveedores: lp.idsProveedores,
      ultima: lp.actualizadoEn ? new Date(lp.actualizadoEn).toLocaleDateString('es-CL') : '—',
      imagenUrl: global?.imagenUrl ?? '',
    };
  }), [productosLocalRaw, globalesPorId, ultimoProveedorPorProducto]);

  useEffect(() => {
    if (!productoActual) return;
    const actualizado = productos.find((p) => p.id === productoActual.id);
    if (actualizado) setProductoActual(actualizado);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productos]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (aviso) setAviso(null); else onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, aviso]);

  useEffect(() => {
    const codigo = normalizarCodigo(codigoInicial ?? '');
    if (autoAbrirRegistro) {
      setModalRegistrar(true);
      if (codigo) { setRegCodigo(codigo); buscarProductoGlobalPorCodigo(codigo); }
    } else if (autoAbrirStock) {
      setModalActualizar(true);
      setUpdTipoMovimiento('reposicion');
      if (codigo) setUpdCodigo(codigo);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoAbrirRegistro, autoAbrirStock, codigoInicial]);

  // ─── Filtrado ───
  const opcionesProveedor = useMemo(() => [
    ...proveedoresLocal
      .map((p) => ({ value: p.id, label: nombreProveedor(p) }))
      .sort((a, b) => a.label.localeCompare(b.label, 'es')),
    { value: SIN_PROVEEDOR, label: 'Sin proveedor' },
  ], [proveedoresLocal]);
  const etiquetaFiltroProveedor = opcionesProveedor.find((o) => o.value === filtroProveedor)?.label ?? null;

  const productoUpdCodigo = productos.find((p) => p.codigo === updCodigo.trim()) || null;

  useEffect(() => {
    if (!modalActualizar || !productoUpdCodigo || productoUpdCodigo.idsProveedores !== null) return;
    sincronizarProveedoresDeProducto(local, productoUpdCodigo.id)
      .catch((error) => console.error('[proveedores] No se pudieron reconstruir los del producto:', error));
  }, [modalActualizar, productoUpdCodigo?.id, productoUpdCodigo?.idsProveedores, local]);

  const productoMovimiento = modalActualizar ? productoUpdCodigo : (modalTransferir ? productoActual : null);
  const idProductoMov = productoMovimiento?.id ?? null;

  const [ultimaRepoMov, setUltimaRepoMov] = useState(null);
  useEffect(() => {
    if (!idProductoMov) { setUltimaRepoMov(null); return undefined; }
    setUltimaRepoMov(null);
    const unsubscribe = suscribirUltimaReposicionProducto(local, idProductoMov, setUltimaRepoMov);
    return () => unsubscribe?.();
  }, [local, idProductoMov]);

  const bloqueoVencido = useMemo(() => {
    if (!productoMovimiento || productoMovimiento.vence === false) return null;
    const dias = diasHastaVencimiento(ultimaRepoMov?.vencimiento);
    if (dias === null || dias > DIAS_VENCIMIENTO_MAX) return null;
    return {
      tipo: dias < 0 ? 'vencido' : 'porVencer',
      dias,
      diasVencido: dias < 0 ? -dias : 0,
      fecha: formatFechaVencimiento(ultimaRepoMov.vencimiento),
      conStock: Number(productoMovimiento.stock) > 0,
    };
  }, [productoMovimiento, ultimaRepoMov]);

  const productosFiltrados = productos.filter((p) => {
    const matchBusqueda =
      p.nombre.toLowerCase().includes(busqueda.toLowerCase()) ||
      p.codigo.includes(busqueda);
    const matchCategoria = !filtroCategoria || p.categoria === filtroCategoria;
    // Mientras llega el último proveedor no se muestra nada, para no enseñar resultados incorrectos
    const matchProveedor = !filtroProveedor || (ultimoProveedorCargado
      && (filtroProveedor === SIN_PROVEEDOR ? !p.idUltimoProveedor : p.idUltimoProveedor === filtroProveedor));
    const matchEstado = !filtroEstado
      || (filtroEstado === ESTADO_SIN_STOCK ? Number(p.stock) <= 0 : p.activo === false);
    return matchBusqueda && matchCategoria && matchProveedor && matchEstado;
  });

  // Se muestran 12 productos y, al seguir bajando, se cargan otros 12
  const { cantidad: cantidadVisible, hayMas, sentinelRef } = useScrollInfinito(
    productosFiltrados.length, 12, [busqueda, filtroCategoria, filtroProveedor, filtroEstado, vista], RETARDO_CARGA_MS,
  );
  const productosVisibles = productosFiltrados.slice(0, cantidadVisible);
  usePrecargaImagenes(productosFiltrados.map((p) => p.imagenUrl), cantidadVisible);
  const marcaCargaMas = hayMas && <MarcaCargaMas sentinelRef={sentinelRef} texto="Cargando más productos…" />;

  // ─── Acciones ───
  function abrirDetalle(producto) {
    setProductoActual(producto);
    setModalDetalle(true);
  }

  async function actualizarMinimoPrecio({ minimo, precio, oferta }) {
    let stockMinimo = productoActual.minimo;
    let precioVenta = productoActual.precio;
    let precioOferta = productoActual.oferta ?? 0;

    if (minimo !== undefined) {
      const minimoIngresado = Number(minimo);
      if (isNaN(minimoIngresado) || minimoIngresado < 0) {
        throw new Error('Revisa el stock mínimo');
      }
      stockMinimo = convertirACantidadBase(minimoIngresado, productoActual.unidad);
    }
    if (precio !== undefined) {
      const precioNum = parseInt(precio);
      if (isNaN(precioNum) || precioNum <= 0) {
        throw new Error('Revisa el precio de venta');
      }
      precioVenta = precioNum;
    }
    if (oferta !== undefined) {
      const ofertaNum = Math.round(Number(oferta));
      if (isNaN(ofertaNum) || ofertaNum < 0) {
        throw new Error('Revisa el precio de oferta');
      }
      precioOferta = ofertaNum;
    }

    try {
      await actualizarProductoLocal(local, productoActual.id, { stockMinimo, precioVenta, oferta: precioOferta }, { usuario });
    } catch (err) {
      const primerError = err?.errores ? Object.values(err.errores)[0] : null;
      throw new Error(primerError ?? 'No se pudo actualizar el producto. Intenta nuevamente.');
    }
  }

  function manejarEscaneo(codigo) {
    if (modalActualizar) { setUpdCodigo(normalizarCodigo(codigo)); return; }
    if (modalRegistrar) {
      setRegCodigo(codigo);
      buscarProductoGlobalPorCodigo(codigo);
      return;
    }
    if (modalTransferir || (!isDesktop && modalDetalle) || pickerVisible) return;
    setBusqueda(codigo);
  }

  function resetRegistrar() {
    setRegCodigo('');
    setRegErrorBusqueda('');
    setRegProductoGlobal(null);
    setRegStockMinimo('');
    setRegPrecioVenta('');
    setRegPrecioOferta('');
    setRegUsoReceta(false);
    setRegVenta(false);
    setRegErrors({});
  }

  function resetActualizar() {
    setUpdCodigo('');
    setUpdCantidad('');
    setUpdTipoMovimiento('');
    setUpdProveedorId('');
    setUpdFechaVencimiento('');
    setUpdValorTotal('');
    setUpdLocalDestino('');
    setUpdErrors({});
  }

  function resetTransferencia() {
    setTransCantidad('');
    setTransLocal('');
    setTransValorTotal('');
    setTransErrors({});
  }

  async function buscarProductoGlobalPorCodigo(codigoParam) {
    const codigo = (codigoParam ?? regCodigo).trim();
    if (!codigo) {
      setRegErrorBusqueda('Ingresa o escanea un código de barras');
      return;
    }
    setRegErrorBusqueda('');
    setRegProductoGlobal(null);
    setRegBuscando(true);
    try {
      const encontrado = await obtenerProductoPorCodigoBarra(codigo);
      if (!encontrado) {
        setRegErrorBusqueda('No existe un producto con ese código en el catálogo global. Regístralo primero en "Productos".');
        return;
      }
      const yaEnLocal = await obtenerProductoLocal(local, encontrado.id);
      if (yaEnLocal) {
        setRegErrorBusqueda(`"${encontrado.nombre}" ya está registrado en este local`);
        return;
      }
      setRegCodigo(encontrado.codigoBarra);
      setRegProductoGlobal(encontrado);
    } catch (err) {
      setRegErrorBusqueda('No se pudo verificar el código. Intenta nuevamente.');
    } finally {
      setRegBuscando(false);
    }
  }

  async function seleccionarProductoGlobal(producto) {
    setRegErrorBusqueda('');
    setRegBuscando(true);
    try {
      const yaEnLocal = await obtenerProductoLocal(local, producto.id);
      if (yaEnLocal) {
        setRegErrorBusqueda(`"${producto.nombre}" ya está registrado en este local`);
        setRegProductoGlobal(null);
        return;
      }
      setRegCodigo(producto.codigoBarra);
      setRegProductoGlobal(producto);
    } catch (err) {
      setRegErrorBusqueda('No se pudo verificar el producto. Intenta nuevamente.');
    } finally {
      setRegBuscando(false);
    }
  }

  async function guardarProducto() {
    if (!regProductoGlobal) return;
    setRegErrors({});
    setRegGuardando(true);
    try {
      const unidadBase = unidadBaseDesdeUnidadMedida(regProductoGlobal.unidadMedida);
      await crearProductoEnLocal(local, regProductoGlobal.id, {
        stockMinimo: convertirACantidadBase(regStockMinimo, unidadBase),
        precioVenta: regPrecioVenta,
        oferta: regPrecioOferta,
        usoReceta: regUsoReceta,
        venta: regVenta,
      });
      const nombreCreado = regProductoGlobal.nombre;
      resetRegistrar();
      mostrarAviso(`"${nombreCreado}" se registró en ${localLabel || 'este local'}.`, 'exito', 'Producto registrado');
    } catch (err) {
      setRegErrors(err?.errores ?? { general: 'No se pudo guardar el producto. Intenta nuevamente.' });
    } finally {
      setRegGuardando(false);
    }
  }

  async function confirmarActualizacion() {
    if (!updCodigo.trim()) {
      mostrarAviso('Ingresa o escanea un código de barras.', 'error', 'Falta el código');
      return;
    }
    if (!productoUpdCodigo) {
      mostrarAviso('No se encontró un producto con ese código en este local.', 'error', 'Producto no encontrado');
      return;
    }
    setUpdErrors({});
    setUpdGuardando(true);
    try {
      const unidadBase = productoUpdCodigo.unidad;
      const esCostoRelevante = updTipoMovimiento === 'reposicion' || updTipoMovimiento === 'transferencia';
      const cantidadIngresada = Number(updCantidad) || 0;
      const valorUnitarioIngreso = cantidadIngresada > 0 ? Number(updValorTotal) / cantidadIngresada : 0;

      await registrarMovimientoStock({
        local,
        idProducto: productoUpdCodigo.id,
        tipoMovimiento: updTipoMovimiento,
        cantidad: convertirACantidadBase(updCantidad, unidadBase),
        unidadBase,
        proveedorId: updTipoMovimiento === 'reposicion' ? updProveedorId : undefined,
        fechaVencimiento: updTipoMovimiento === 'reposicion' ? updFechaVencimiento : undefined,
        requiereVencimiento: productoUpdCodigo.vence !== false,
        localDestino: updTipoMovimiento === 'transferencia' ? updLocalDestino : undefined,
        valorUnitario: esCostoRelevante ? convertirValorUnitarioABase(valorUnitarioIngreso, unidadBase) : undefined,
        usuario,
      });
      resetActualizar();
      mostrarAviso('El movimiento de stock se registró correctamente.', 'exito', 'Movimiento registrado');
    } catch (err) {
      setUpdErrors(err?.errores ?? { general: 'No se pudo registrar el movimiento. Intenta nuevamente.' });
    } finally {
      setUpdGuardando(false);
    }
  }

  async function toggleActivo() {
    if (!productoActual) return;
    const nuevoActivo = !productoActual.activo;
    try {
      await cambiarEstadoProductoLocal(local, productoActual.id, nuevoActivo);
      setProductoActual((prev) => (prev ? { ...prev, activo: nuevoActivo } : prev));
    } catch (err) {
      mostrarAviso('No se pudo actualizar el estado. Intenta nuevamente.', 'error', 'No se pudo actualizar');
    }
  }

  async function toggleUsoReceta() {
    if (!productoActual) return;
    const nuevoUso = !productoActual.usoReceta;
    try {
      await cambiarUsoRecetaProductoLocal(local, productoActual.id, nuevoUso);
      setProductoActual((prev) => (prev ? { ...prev, usoReceta: nuevoUso, venta: !nuevoUso } : prev));
    } catch (err) {
      mostrarAviso('No se pudo actualizar el uso como ingrediente. Intenta nuevamente.', 'error', 'No se pudo actualizar');
    }
  }

  async function toggleVenta() {
    if (!productoActual || !productoActual.usoReceta) return;
    const nuevaVenta = !productoActual.venta;
    try {
      await cambiarVentaProductoLocal(local, productoActual.id, nuevaVenta);
      setProductoActual((prev) => (prev ? { ...prev, venta: nuevaVenta } : prev));
    } catch (err) {
      mostrarAviso('No se pudo actualizar la disponibilidad para la venta. Intenta nuevamente.', 'error', 'No se pudo actualizar');
    }
  }

  async function toggleOferta() {
    if (!productoActual) return;
    const nuevaOfertaActiva = !productoActual.ofertaActiva;
    try {
      await cambiarOfertaActivaProductoLocal(local, productoActual.id, nuevaOfertaActiva);
      setProductoActual((prev) => (prev ? { ...prev, ofertaActiva: nuevaOfertaActiva } : prev));
    } catch (err) {
      mostrarAviso(err?.errores?.general ?? 'No se pudo actualizar la oferta. Intenta nuevamente.', 'error', 'No se pudo actualizar');
    }
  }

  async function confirmarTransferencia() {
    const errores = {};
    const cant = Number(transCantidad);
    if (!transCantidad.trim() || isNaN(cant) || cant <= 0) {
      errores.cantidad = 'Ingresa una cantidad válida (mayor que 0)';
    }
    if (!transLocal.trim()) {
      errores.localDestino = 'Selecciona un local de destino';
    }
    const valorTotalNum = Number(transValorTotal);
    if (!transValorTotal.trim() || isNaN(valorTotalNum) || valorTotalNum <= 0) {
      errores.valorUnitario = 'Ingresa el costo total de lo transferido';
    }
    if (Object.keys(errores).length > 0) {
      setTransErrors(errores);
      return;
    }

    setTransErrors({});
    setTransGuardando(true);
    try {
      const unidadBase = productoActual.unidad;
      const valorUnitarioIngreso = cant > 0 ? valorTotalNum / cant : 0;

      await transferirProductoEntreLocales(productoActual.id, local, transLocal, convertirACantidadBase(cant, unidadBase), {
        usuario,
        valorUnitario: convertirValorUnitarioABase(valorUnitarioIngreso, unidadBase),
        requiereVencimiento: productoActual.vence !== false,
      });
      const destinoLabel = LOCAL_LABELS?.[transLocal] ?? transLocal;
      resetTransferencia();
      mostrarAviso(`${formatStock(convertirACantidadBase(cant, unidadBase), unidadBase)} enviados a "${destinoLabel}".`, 'exito', 'Transferencia realizada');
    } catch (err) {
      setTransErrors(err?.errores ?? { general: 'No se pudo realizar la transferencia. Intenta nuevamente.' });
    } finally {
      setTransGuardando(false);
    }
  }

  // ─── Variables CSS de tema ───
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
      <SessionWarningBanner />

      <BarcodeScanner onScan={manejarEscaneo} enabled={!aviso} minLength={6} bloquearEnter />

      {/* ─── Header ─── */}
      <div className="gp-topbar">
        <div className="gp-topbar-row">
          <div>
            <p className="gp-topbar-title">Gestión de productos</p>
            <p className="gp-topbar-sub">
              {cargandoProductos || (usaFiltroProveedor && !ultimoProveedorCargado)
                ? 'Cargando productos...'
                : `${productosFiltrados.length} productos${localLabel ? ` · ${localLabel}` : ''}`}
            </p>
          </div>
          <div className="gp-topbar-actions">
            <button className="gp-close-btn" onClick={onClose} aria-label="Cerrar">✕</button>
          </div>
        </div>
      </div>

      {/* ─── Buscador ─── */}
      <div className="gp-search-wrap">
        <div className="gp-search-row">
          <input
            ref={buscadorRef}
            className="gp-search-input"
            placeholder="Buscar por nombre o código..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
          />
          {busqueda.length > 0 && (
            <button className="gp-search-clear-btn" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda">✕</button>
          )}
          <button className="gp-search-scan-btn" onClick={() => buscadorRef.current?.focus()} aria-label="Escanear con la pistola" title="Escanea un producto con la pistola">▦</button>
        </div>
      </div>

      {/* ─── Filtros ─── */}
      <div className="gp-filter-wrap">
        <button
          className={`gp-filter-dropdown${filtroCategoria ? ' active' : ''}`}
          onClick={() => setPickerVisible('categoria')}
        >
          <span className={`gp-filter-dropdown-text${filtroCategoria ? ' active' : ''}`}>
            {filtroCategoria ?? 'Categoría'}
          </span>
          <span className={`gp-filter-dropdown-arrow${filtroCategoria ? ' active' : ''}`}>▾</span>
        </button>

        <button
          className={`gp-filter-dropdown${filtroProveedor ? ' active' : ''}`}
          onClick={() => setPickerVisible('proveedor')}
        >
          <span className={`gp-filter-dropdown-text${filtroProveedor ? ' active' : ''}`}>
            {etiquetaFiltroProveedor ?? 'Último proveedor'}
          </span>
          <span className={`gp-filter-dropdown-arrow${filtroProveedor ? ' active' : ''}`}>▾</span>
        </button>

        <button
          className={`gp-filter-dropdown${filtroEstado ? ' active' : ''}`}
          onClick={() => setPickerVisible('estado')}
        >
          <span className={`gp-filter-dropdown-text${filtroEstado ? ' active' : ''}`}>
            {OPCIONES_ESTADO.find((o) => o.value === filtroEstado)?.label ?? 'Estado'}
          </span>
          <span className={`gp-filter-dropdown-arrow${filtroEstado ? ' active' : ''}`}>▾</span>
        </button>

        {(filtroCategoria || filtroProveedor || filtroEstado) && (
          <button className="gp-filter-clear" onClick={() => { setFiltroCategoria(null); setFiltroProveedor(null); setFiltroEstado(null); }} aria-label="Limpiar filtros">
            ✕
          </button>
        )}

        <div className="gp-view-toggle">
          <button
            className={`gp-view-toggle-btn${vista === 'list' ? ' active' : ''}`}
            onClick={() => setVista('list')}
            aria-label="Ver en lista"
            title="Ver en lista"
          >
            ☰
          </button>
          <button
            className={`gp-view-toggle-btn${vista === 'grid' ? ' active' : ''}`}
            onClick={() => setVista('grid')}
            aria-label="Ver en cuadrícula"
            title="Ver en cuadrícula"
          >
            ▦
          </button>
        </div>
      </div>

      {/* ─── Picker de filtros ─── */}
      <FiltroPickerModal
        isDesktop={isDesktop}
        tipo={pickerVisible}
        valorActual={pickerVisible === 'categoria' ? filtroCategoria : pickerVisible === 'estado' ? filtroEstado : filtroProveedor}
        opciones={pickerVisible === 'categoria' ? categorias : pickerVisible === 'estado' ? OPCIONES_ESTADO : opcionesProveedor}
        onSelect={(opcion) => {
          if (pickerVisible === 'categoria') setFiltroCategoria(opcion);
          else if (pickerVisible === 'estado') setFiltroEstado(opcion);
          else setFiltroProveedor(opcion);
          setPickerVisible(false);
        }}
        onClose={() => setPickerVisible(false)}
      />

      {/* ─── Layout desktop ─── */}
      {isDesktop ? (
        <div className="gp-master-detail">

          {/* ─── Panel izquierdo: lista ─── */}
          <div className={`gp-master-panel${productoActual ? ' has-selection' : ''}`}>
            {vista === 'grid' ? (
              <div className="gp-grid">
                {productosVisibles.map((item) => (
                  <TarjetaProductoGrid key={item.id} item={item} selected={productoActual?.id === item.id} onClick={() => abrirDetalle(item)} />
                ))}
                {marcaCargaMas}
              </div>
            ) : (
              <div className="gp-list">
                {productosVisibles.map((item) => (
                  <TarjetaProducto key={item.id} item={item} selected={productoActual?.id === item.id} onClick={() => abrirDetalle(item)} />
                ))}
                {marcaCargaMas}
              </div>
            )}
            <div className="gp-fab-row">
              <button className="gp-fab gp-fab-update" onClick={() => setModalActualizar(true)}>↑  Actualizar stock</button>
              <button className="gp-fab gp-fab-register" onClick={() => setModalRegistrar(true)}>+  Registrar producto</button>
            </div>
          </div>

          {/* ─── Panel derecho: detalle ─── */}
          <div className={`gp-detail-panel${productoActual ? ' has-selection' : ''}`}>
            {productoActual ? (
              <>
                <div className="gp-sheet-header">
                  <span className="gp-sheet-title">{productoActual.nombre}</span>
                </div>
                <DetalleContenido
                  producto={productoActual}
                  onActualizar={actualizarMinimoPrecio}
                  onTransferir={() => setModalTransferir(true)}
                  onToggleActivo={toggleActivo}
                  onToggleOferta={toggleOferta}
                  onToggleUsoReceta={toggleUsoReceta}
                  onToggleVenta={toggleVenta}
                  local={local}
                />
              </>
            ) : (
              <div className="gp-detail-empty">
                <div className="gp-detail-empty-text">Selecciona un producto para ver su detalle</div>
              </div>
            )}
          </div>

        </div>
      ) : (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          {vista === 'grid' ? (
            <div className="gp-grid">
              {productosVisibles.map((item) => (
                <TarjetaProductoGrid key={item.id} item={item} onClick={() => abrirDetalle(item)} />
              ))}
              {marcaCargaMas}
            </div>
          ) : (
            <div className="gp-list">
              {productosVisibles.map((item) => (
                <TarjetaProducto key={item.id} item={item} onClick={() => abrirDetalle(item)} />
              ))}
              {marcaCargaMas}
            </div>
          )}
          <div className="gp-fab-row">
            <button className="gp-fab gp-fab-update" onClick={() => setModalActualizar(true)}>↑  Actualizar stock</button>
            <button className="gp-fab gp-fab-register" onClick={() => setModalRegistrar(true)}>+  Registrar producto</button>
          </div>
        </div>
      )}

      {/* ─── Modal: Detalle (solo móvil) ─── */}
      <DetalleModal
        isDesktop={isDesktop}
        visible={modalDetalle}
        producto={productoActual}
        onClose={() => setModalDetalle(false)}
        onActualizar={actualizarMinimoPrecio}
        onTransferir={() => setModalTransferir(true)}
        onToggleActivo={toggleActivo}
        onToggleOferta={toggleOferta}
        onToggleUsoReceta={toggleUsoReceta}
        onToggleVenta={toggleVenta}
        local={local}
      />

      {/* ─── Modal: Actualizar stock ─── */}
      <ActualizarStockModal
        isDesktop={isDesktop}
        visible={modalActualizar}
        onClose={() => { setModalActualizar(false); resetActualizar(); }}
        onConfirmar={confirmarActualizacion}
        codigo={updCodigo} setCodigo={setUpdCodigo}
        cantidad={updCantidad} setCantidad={setUpdCantidad}
        tipoMovimiento={updTipoMovimiento} setTipoMovimiento={setUpdTipoMovimiento}
        productoEncontrado={productoUpdCodigo}
        bloqueoVencido={bloqueoVencido}
        proveedores={proveedoresLocal}
        proveedorId={updProveedorId} setProveedorId={setUpdProveedorId}
        fechaVencimiento={updFechaVencimiento} setFechaVencimiento={setUpdFechaVencimiento}
        valorTotal={updValorTotal} setValorTotal={setUpdValorTotal}
        localesDestino={(LOCALES_LIST ?? []).filter((l) => l !== local)}
        localLabels={LOCAL_LABELS ?? {}}
        localDestino={updLocalDestino} setLocalDestino={setUpdLocalDestino}
        guardando={updGuardando}
        errors={updErrors}
      />

      {/* ─── Modal: Registrar producto ─── */}
      <RegistrarModal
        isDesktop={isDesktop}
        visible={modalRegistrar}
        onClose={() => { setModalRegistrar(false); resetRegistrar(); }}
        onGuardar={guardarProducto}
        codigo={regCodigo} setCodigo={setRegCodigo}
        onBuscarCodigo={() => buscarProductoGlobalPorCodigo()}
        buscando={regBuscando}
        errorBusqueda={regErrorBusqueda}
        productoGlobal={regProductoGlobal}
        productosGlobales={productosGlobales}
        onSeleccionarGlobal={seleccionarProductoGlobal}
        stockMinimo={regStockMinimo} setStockMinimo={setRegStockMinimo}
        precioVenta={regPrecioVenta} setPrecioVenta={setRegPrecioVenta}
        precioOferta={regPrecioOferta} setPrecioOferta={setRegPrecioOferta}
        usoReceta={regUsoReceta} setUsoReceta={setRegUsoReceta}
        venta={regVenta} setVenta={setRegVenta}
        guardando={regGuardando}
        errors={regErrors}
      />

      {/* ─── Modal: Transferir a otro local ─── */}
      <TransferirModal
        isDesktop={isDesktop}
        visible={modalTransferir}
        onClose={() => { setModalTransferir(false); resetTransferencia(); }}
        onConfirmar={confirmarTransferencia}
        producto={productoActual}
        cantidad={transCantidad} setCantidad={setTransCantidad}
        local={transLocal} setLocal={setTransLocal}
        valorTotal={transValorTotal} setValorTotal={setTransValorTotal}
        localesDestino={(LOCALES_LIST ?? []).filter((l) => l !== local)}
        localLabels={LOCAL_LABELS ?? {}}
        bloqueoVencido={bloqueoVencido?.tipo === 'vencido' && bloqueoVencido.conStock ? bloqueoVencido : null}
        guardando={transGuardando}
        errors={transErrors}
      />

      {/* ─── Aviso final ─── */}
      <AvisoFlotante aviso={aviso} onAceptar={() => setAviso(null)} />

    </div>
  );
}