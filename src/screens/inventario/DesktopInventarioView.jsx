import { useEffect, useState } from 'react';
import { FiChevronDown, FiCheckCircle, FiInbox, FiTruck } from 'react-icons/fi';

import { LOCAL_LABELS, HOY_IDX } from './inventarioData';
import { getLevel, getVencLevel, nextVisitOffset, formatearPrecioCorto } from './inventarioHelpers';
import { calcularSugerenciasCompra, textoProximaVisita } from '../../models/SugerenciaCompraModel';
import { nombreProveedor, getInitials } from '../../models/ProveedorModel';

import { Badge } from './InventarioShared';
import {
  Subseccion, FilaStockConVencimiento, TituloConAyuda, DetalleMetricas, DetalleRecetas, resumenMetricasLocal,
  crearFiltroInactivos,
} from './AlertasInventarioShared';
import { useRecetasLocal } from './UseRecetasLocal';
import { StockAlertCard, VencimientoCard, ProductoRecienteCard, CalendarioSemanal } from './AlertCards';
import { FloatingKPIList, FloatingSheet, FloatingReporte, FloatingVisitanHoy } from './FloatingSheet';
import {
  ModalDetalleStock, ModalDetalleVencimiento,
  ModalDetalleProveedor, ModalNuevoProveedor,
} from './DetalleModals';

import '../../css/DesktopInventarioView.css';

// ─── Línea de sugerencia de compra ───
function LineaSugerenciaCompra({ sugerencia }) {
  const { mejor, proveedores } = sugerencia;
  const base = {
    display: 'flex', alignItems: 'center', gap: 6, fontSize: 12,
    padding: '2px 10px 8px', color: 'var(--c-textSecondary, var(--color-texto-secundario))',
  };
  if (!mejor) {
    return (
      <div style={base}>
        <FiTruck size={12} />
        <span>Sin proveedor conocido para este producto</span>
      </div>
    );
  }
  const visitaHoy = mejor.diasHasta === 0;
  return (
    <div style={{ ...base, color: visitaHoy ? 'var(--color-aviso-texto)' : base.color, fontWeight: visitaHoy ? 600 : 400 }}>
      <FiTruck size={12} />
      <span>
        Comprar a <b>{mejor.etiqueta}</b> · visita {textoProximaVisita(mejor.diasHasta)}
        {proveedores.length > 1 ? ` (+${proveedores.length - 1} más)` : ''}
      </span>
    </div>
  );
}

// ─── VISTA DESKTOP · MODO INVENTARIO ───
export default function DesktopInventarioView({
  activeLocal,
  alertas,
  proveedores,
  productosData,
  inventarioReciente,
  modalStock,     setModalStock,
  modalVenc,      setModalVenc,
  modalProv,      setModalProv,
  modalNuevoProv, setModalNuevoProv,
  handleGuardarProveedor,
  setProductosData,
  visitanHoyVisible,        setVisitanHoyVisible,
  visitanHoyDismissedToday, setVisitanHoyDismissedToday,
}) {

  // ─── Estado ───
  const [kpiMetricas,    setKpiMetricas]    = useState(false);
  const [kpiRecetas,     setKpiRecetas]     = useState(false);
  const [kpiProveedores, setKpiProveedores] = useState(false);
  const [agendaHoyModal, setAgendaHoyModal] = useState(false);
  const [reporteModal,   setReporteModal]   = useState(false);

  // ─── Datos en vivo del local ───
  const {
    stockData: stockLocal, vencimientosData: vencLocal, inventarioReciente: recienteLocal,
    ofertasActivas, productosLocal, agregarAviso,
  } = alertas;

  const { resumen: resumenRecetas, cargando: cargandoRecetas } = useRecetasLocal(activeLocal, productosLocal);

  // ─── Productos desactivados (activo:false) ───
  // Las alertas los ignoran; proveedores, métricas y recetas los muestran con etiqueta.
  const { estaInactivo, marcarInactivos } = crearFiltroInactivos(productosLocal);

  const stockActivo = stockLocal.filter(i => !estaInactivo(i));
  const vencActivo  = vencLocal.filter(i => !estaInactivo(i));

  const itemVencimiento = modalVenc ? (vencActivo.find(i => i.id === modalVenc.id) ?? null) : null;
  useEffect(() => {
    if (modalVenc && !itemVencimiento) setModalVenc(null);
  }, [modalVenc, itemVencimiento, setModalVenc]);

  // ─── Derivados ───
  const criticos       = stockActivo.filter(i => ['critical', 'out'].includes(getLevel(i)));
  const bajos          = stockActivo.filter(i => getLevel(i) === 'low');
  const vencLocalMarcado      = marcarInactivos(vencLocal);
  const ofertasMarcadas       = marcarInactivos(ofertasActivas);
  const metricas       = resumenMetricasLocal(vencLocal, ofertasActivas);
  const vencimientosOrdenados = [...vencActivo].sort((a, b) => a.vence - b.vence);
  const vencidos       = vencimientosOrdenados.filter(i => getVencLevel(i.vence) === 'expired');
  const porVencer      = vencimientosOrdenados.filter(i => getVencLevel(i.vence) !== 'expired');
  const provLocal      = proveedores.filter(p => p.locales.includes(activeLocal));
  const provHoy        = provLocal.filter(p => p.dias.includes(HOY_IDX));
  const provProximos   = [...provLocal].sort((a, b) => nextVisitOffset(a.dias) - nextVisitOffset(b.dias));
  const totalProvLocal = provLocal.length;

  const paraMostrar = (p) => ({
    id: p.id, empresa: p.empresa, telefono: p.telefono, dias: p.dias, locales: p.locales, activo: p.activo,
    nombre: nombreProveedor(p),
    initials: getInitials(nombreProveedor(p)),
    tipo: p.empresa,
  });
  const provLocalVista = provLocal.map(paraMostrar);
  const provHoyVista = provHoy.map(paraMostrar);
  const vencPorId = new Map(vencActivo.map(i => [i.id, i]));
  const vencPorIdTodos = new Map(vencLocal.map(i => [i.id, i]));

  // ─── Sugerencia de compra ───
  // Incluye productos desactivados (marcados con inactivo:true) para mostrarlos con etiqueta
  // en la agenda / detalle de proveedores. Las tarjetas de alerta solo usan los activos.
  const alertasStock = [
    ...stockLocal.filter(i => ['critical', 'out'].includes(getLevel(i))),
    ...stockLocal.filter(i => getLevel(i) === 'low'),
  ]
    .filter((i) => {
      const venc = vencPorIdTodos.get(i.id);
      return !(venc && getVencLevel(venc.vence) === 'expired');
    })
    .map((i) => ({ ...i, nivel: getLevel(i), inactivo: estaInactivo(i) }));
  const sugerencias = calcularSugerenciasCompra({ alertas: alertasStock, proveedores: provLocal, hoyIdx: HOY_IDX });
  // Solo cuentan los productos activos: los desactivados no se piden.
  const cantPorPedir = (idProveedor) => (sugerencias.porProveedor.get(idProveedor) ?? []).filter(x => !x.inactivo).length;

  const itemStockModal = modalStock
    ? { ...(stockLocal.find(i => i.id === modalStock.id) ?? modalStock), venc: vencPorId.get(modalStock.id) ?? null }
    : null;
  const renderAlertaStock = (item) => {
    const sugerencia = sugerencias.porProducto.get(item.id);
    const contenido = (
      <>
        <StockAlertCard item={item} onVerDetalle={setModalStock} compact />
        {sugerencia && <LineaSugerenciaCompra sugerencia={sugerencia} />}
      </>
    );
    const venc = vencPorId.get(item.id);
    if (!venc) return <div key={item.id}>{contenido}</div>;
    return (
      <FilaStockConVencimiento
        key={item.id}
        vencido={getVencLevel(venc.vence) === 'expired'}
        onAbrir={() => setModalStock(item)}
      >
        {contenido}
      </FilaStockConVencimiento>
    );
  };

  return (
    <>
      <div className="div-scroll">

        {/* ─── Fila KPIs + agenda ─── */}
        <div className="div-kpi-row">

          {/* ─── KPI Métricas ─── */}
          <button data-tour="inv-metricas" type="button" onClick={() => setKpiMetricas(true)} className="div-kpi-card div-kpi-productos">
            <span className="div-section-label">PRODUCTOS</span>
            <div className="div-metric-grid">
              {[
                { label: 'En riesgo',       value: formatearPrecioCorto(metricas.valorRiesgo),
                  color: metricas.valorVencido > 0 ? 'var(--color-peligro)' : metricas.valorPorVencer > 0 ? 'var(--color-aviso)' : 'var(--c-textPrimary)' },
                { label: 'Stock bajo',      value: criticos.length + bajos.length, color: criticos.length > 0 ? 'var(--color-peligro)' : 'var(--color-aviso)' },
                { label: 'Ofertas',         value: metricas.nOfertas, color: metricas.nOfertas > 0 ? 'var(--color-exito)' : 'var(--c-textPrimary)' },
              ].map((m, i) => (
                <div key={i} className={`div-metric-card${typeof m.value === 'string' ? ' div-metric-card-wide' : ''}`}>
                  <span className="div-metric-label" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>{m.label}</span>
                  <span
                    className="div-metric-value"
                    style={{
                      color: m.color, whiteSpace: 'nowrap', maxWidth: '100%',
                      // Montos largos: letra más chica según la cantidad de caracteres
                      ...(typeof m.value === 'string'
                        ? { fontSize: m.value.length <= 8 ? 18 : m.value.length <= 10 ? 16 : m.value.length <= 12 ? 14 : 12 }
                        : null),
                    }}
                  >
                    {m.value}
                  </span>
                </div>
              ))}
            </div>
            <div className="div-kpi-tap">
              <FiChevronDown size={12} />
              <span>Ver detalle</span>
            </div>
          </button>

          {/* ─── KPI Producto elaborado ─── */}
          <button data-tour="inv-recetas" type="button" onClick={() => setKpiRecetas(true)} className="div-kpi-card div-kpi-recetas">
            <span className="div-section-label">PRODUCTO ELABORADO</span>
            <div className="div-metric-grid">
              {[
                { label: 'Total', value: cargandoRecetas ? '…' : resumenRecetas.total, color: 'var(--c-textPrimary)' },
                { label: 'Preparables', value: cargandoRecetas ? '…' : `${resumenRecetas.preparables}/${resumenRecetas.activas}`,
                  color: resumenRecetas.activas > resumenRecetas.preparables ? 'var(--color-peligro)' : 'var(--color-exito)' },
                { label: 'Incompletas', value: cargandoRecetas ? '…' : resumenRecetas.incompletas,
                  color: resumenRecetas.incompletas > 0 ? 'var(--color-aviso)' : 'var(--c-textPrimary)' },
              ].map((m, i) => (
                <div key={i} className="div-metric-card">
                  <span className="div-metric-label" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>{m.label}</span>
                  <span
                    className="div-metric-value"
                    style={{
                      color: m.color, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%',
                      ...(String(m.value).length > 5 ? { fontSize: 'clamp(12px, 1.6vw, 17px)' } : null),
                    }}
                  >
                    {m.value}
                  </span>
                </div>
              ))}
            </div>
            <div className="div-kpi-tap">
              <FiChevronDown size={12} />
              <span>Ver detalle</span>
            </div>
          </button>

          {/* ─── KPI Proveedores ─── */}
          <button data-tour="inv-proveedores" type="button" onClick={() => setKpiProveedores(true)} className="div-kpi-card div-kpi-proveedores">
            <span className="div-section-label">PROVEEDORES</span>
            <div className="div-metric-grid">
              {[
                { label: 'Total',       value: totalProvLocal, color: 'var(--c-textPrimary)' },
                { label: 'Visitan hoy', value: provHoy.length, color: provHoy.length > 0 ? 'var(--color-aviso)' : 'var(--c-textPrimary)' },
              ].map((m, i) => (
                <div key={i} className="div-metric-card">
                  <span className="div-metric-label">{m.label}</span>
                  <span className="div-metric-value" style={{ color: m.color }}>{m.value}</span>
                </div>
              ))}
            </div>
            <div className="div-kpi-tap">
              <FiChevronDown size={12} />
              <span>Ver próximas visitas</span>
            </div>
          </button>

          {/* ─── Agenda semanal ─── */}
          <div data-tour="inv-agenda" className="div-kpi-card div-kpi-agenda">
            <span className="div-section-label" style={{ marginBottom: 8, display: 'block' }}>AGENDA SEMANAL</span>
            <CalendarioSemanal
              proveedores={provLocalVista}
              compact
              onDiaPress={() => setAgendaHoyModal(true)}
            />
            <div className="div-kpi-agenda-hint">
              Presiona en el día de hoy para mas información
            </div>
          </div>

        </div>

        {/* ─── 3 columnas inferiores ─── */}
        <div className="div-content-area">

          {/* ─── Col 1: Stock a reponer ─── */}
          <div data-tour="inv-stock-critico" className="div-col3">
            <div className="div-card">
              <div className="div-card-header">
                <TituloConAyuda titulo="STOCK A REPONER" />
                <Badge label={`${criticos.length + bajos.length} productos`} level={criticos.length > 0 ? 'critical' : 'low'} />
              </div>
              {criticos.length === 0 && bajos.length === 0 ? (
                <div className="div-empty-card">
                  <FiCheckCircle size={18} color="var(--color-exito)" />
                  <span>Sin alertas en {LOCAL_LABELS[activeLocal]}</span>
                </div>
              ) : (
                <>
                  <Subseccion titulo="Stock crítico" cantidad={criticos.length} color="var(--color-peligro)" textoVacio="Sin productos en nivel crítico">
                    {criticos.map(renderAlertaStock)}
                  </Subseccion>
                  <Subseccion titulo="Stock bajo" cantidad={bajos.length} color="var(--color-aviso)" textoVacio="Sin productos con stock bajo">
                    {bajos.map(renderAlertaStock)}
                  </Subseccion>
                </>
              )}
            </div>
          </div>

          {/* ─── Col 2: Control de vencimientos ─── */}
          <div data-tour="inv-por-vencer" className="div-col3">
            <div className="div-card">
              <div className="div-card-header">
                <TituloConAyuda titulo="CONTROL DE VENCIMIENTOS" />
                <Badge
                  label={`${vencActivo.length} productos`}
                  level={vencidos.length > 0 ? 'critical' : porVencer.length > 0 ? 'warning' : 'ok'}
                />
              </div>
              {vencActivo.length === 0 ? (
                <div className="div-empty-card">
                  <FiCheckCircle size={18} color="var(--color-exito)" />
                  <span>Sin vencimientos próximos</span>
                </div>
              ) : (
                <>
                  <Subseccion titulo="Vencidos" cantidad={vencidos.length} color="var(--color-peligro)" textoVacio="Sin productos vencidos">
                    {vencidos.map(item => (
                      <VencimientoCard key={item.id} item={item} onVerDetalle={setModalVenc} compact />
                    ))}
                  </Subseccion>
                  <Subseccion titulo="Por vencer" cantidad={porVencer.length} color="var(--color-aviso)" textoVacio="Sin productos por vencer">
                    {porVencer.map(item => (
                      <VencimientoCard key={item.id} item={item} onVerDetalle={setModalVenc} compact />
                    ))}
                  </Subseccion>
                </>
              )}
            </div>
          </div>

          {/* ─── Col 3: Productos recientes ─── */}
          <div data-tour="inv-ingresados" className="div-col3">
            <div className="div-card">
              <div className="div-card-header">
                <span className="div-section-label">INGRESADOS HOY</span>
                <Badge label={`${recienteLocal.length}`} level="info" />
              </div>
              {recienteLocal.length === 0 ? (
                <div className="div-empty-card">
                  <FiInbox size={18} color="var(--c-placeholder, #B0ADA8)" />
                  <span>Sin ingresos hoy</span>
                </div>
              ) : (
                recienteLocal.map(item => <ProductoRecienteCard key={item.id} item={item} />)
              )}
            </div>
          </div>

        </div>

        <div style={{ height: 24 }} />
      </div>

      {/* ─── Modales de detalle ─── */}
      <ModalDetalleStock
        item={itemStockModal}
        onClose={() => setModalStock(null)}
        onVerVencimiento={(venc) => { setModalStock(null); setModalVenc(venc); }}
      />
      <ModalDetalleVencimiento item={itemVencimiento} onClose={() => setModalVenc(null)} onAviso={agregarAviso} />
      <ModalNuevoProveedor     visible={modalNuevoProv} onClose={() => setModalNuevoProv(false)} onGuardar={handleGuardarProveedor} localFijo={activeLocal} />

      {/* ─── KPI Flotantes ─── */}
      <FloatingSheet
        visible={kpiMetricas}
        onClose={() => setKpiMetricas(false)}
        title={`Productos · ${LOCAL_LABELS[activeLocal]}`}
      >
        <DetalleMetricas vencLocal={vencLocalMarcado} ofertasActivas={ofertasMarcadas} />
      </FloatingSheet>

      <FloatingSheet
        visible={kpiRecetas}
        onClose={() => setKpiRecetas(false)}
        title={`Asignación de ingredientes · ${LOCAL_LABELS[activeLocal]}`}
      >
        <DetalleRecetas resumen={resumenRecetas} localLabel={LOCAL_LABELS[activeLocal]} />
      </FloatingSheet>

      <FloatingKPIList
        visible={kpiProveedores}
        onClose={() => setKpiProveedores(false)}
        title={`Próximas visitas · ${LOCAL_LABELS[activeLocal]}`}
        items={provProximos}
        renderItem={p => (
          <button type="button" key={p.id} onClick={() => setModalProv(p)} className="div-kpi-prov-row">
            <span className="div-kpi-prov-avatar">{getInitials(nombreProveedor(p))}</span>
            <span className="div-kpi-prov-info">
              <span className="div-kpi-prov-nombre">{nombreProveedor(p)}</span>
              <span className="div-kpi-prov-hint">Presiona para mas información</span>
            </span>
            <Badge label={`En ${nextVisitOffset(p.dias)} días`} level="info" />
          </button>
        )}
      />

      {/* ─── Flotante Agenda HOY ─── */}
      <FloatingSheet
        visible={agendaHoyModal}
        onClose={() => setAgendaHoyModal(false)}
        title="Proveedores que visitan hoy"
      >
        {provHoy.length === 0
          ? <p className="div-agenda-empty">Ningún proveedor visita hoy</p>
          : provHoy.map(p => (
              <button type="button" key={p.id} onClick={() => setModalProv(p)} className="div-kpi-prov-row" style={{ marginBottom: 10 }}>
                <span className="div-kpi-prov-avatar">{getInitials(nombreProveedor(p))}</span>
                <span className="div-kpi-prov-info">
                  <span className="div-kpi-prov-nombre">{nombreProveedor(p)}</span>
                  <span className="div-kpi-prov-hint">Presiona para mas información</span>
                </span>
                {cantPorPedir(p.id) > 0 && (
                  <Badge label={`${cantPorPedir(p.id)} por pedir`} level="low" />
                )}
              </button>
            ))
        }
      </FloatingSheet>

      {/* ─── Reporte flotante ─── */}
      <FloatingReporte
        visible={reporteModal}
        onClose={() => setReporteModal(false)}
        activeLocal={activeLocal}
        localLabels={LOCAL_LABELS}
      />

      {/* ─── Recordatorio de proveedores al entrar ─── */}
      <FloatingVisitanHoy
        visible={visitanHoyVisible}
        onClose={() => setVisitanHoyVisible(false)}
        onNoMostrarHoy={() => {
          setVisitanHoyVisible(false);
          setVisitanHoyDismissedToday(true);
        }}
        provHoy={provHoyVista}
        onVerProveedor={(vista) => {
          // Abre el mismo detalle que la agenda (con la sugerencia de compra) y cierra el recordatorio.
          setVisitanHoyVisible(false);
          setModalProv(provHoy.find(p => p.id === vista.id) ?? vista);
        }}
      />

      {/* ─── Modal de detalle de proveedor ─── */}
      <ModalDetalleProveedor
        proveedor={modalProv}
        onClose={() => setModalProv(null)}
        localActivo={activeLocal}
        stockSugerido={modalProv ? (sugerencias.porProveedor.get(modalProv.id) ?? []) : undefined}
      />
    </>
  );
}