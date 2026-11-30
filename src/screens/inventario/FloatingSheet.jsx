import { useState, useEffect, useRef } from 'react';
import { FiX, FiInfo, FiDownload, FiTruck } from 'react-icons/fi';
import { obtenerIngresosPorRango } from '../../controllers/HistorialStockControl';
import { obtenerProductosGlobales } from '../../controllers/ProductoControl';
import { nombreProveedor } from '../../models/ProveedorModel';
import {
  unidadBaseDesdeUnidadMedida, convertirValorUnitarioAIngreso, formatStock, etiquetaUnidadIngreso,
} from './gestionProductosData';
import '../../css/FloatingSheet.css';



// ─── Overlay borroso (fondo oscuro que cierra al hacer click) ────────────────
export function BlurOverlay({ onPress, children }) {
  return (
    <div className="inv-blur-overlay" onClick={onPress}>
      <div onClick={(e) => e.stopPropagation()}>{children}</div>
    </div>
  );
}

// ─── Hook simple para saber si estamos en mobile ─────────────────────────────
function useIsMobile() {
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return isMobile;
}

// ─── Pantalla flotante genérica centrada ─────────────────────────────────────
// `ancho` (opcional) reemplaza el ancho de escritorio, para contenido ancho como tablas.
export function FloatingSheet({ visible, onClose, title, children, ancho }) {
  const isMobile = useIsMobile();
  if (!visible) return null;

  return (
    <BlurOverlay onPress={onClose}>
      <div
        className="inv-fl-sheet"
        style={{ width: isMobile ? '96vw' : (ancho ?? 'min(75vw, 900px)'), maxHeight: isMobile ? '90vh' : '85vh' }}
      >
        <div className="inv-fl-header">
          <h2 className="inv-fl-title">{title}</h2>
          <button type="button" className="inv-fl-close" onClick={onClose} aria-label="Cerrar">
            <FiX size={20} />
          </button>
        </div>
        <div className="inv-fl-body">
          {children}
        </div>
      </div>
    </BlurOverlay>
  );
}

// ─── Reporte de inventario (ingresos al sistema) ─────────────────────────────
// Muestra los ingresos de stock del local (compras a proveedores, transferencias recibidas y
// devoluciones) leídos desde historialStock, para un día, una semana (7 días) o un mes.

const ZONA_HORARIA = 'America/Santiago';
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const TIPOS_LABEL = { reposicion: 'Compra', transferencia: 'Transferencia', devolucion: 'Devolución' };

const pad2 = (n) => String(n).padStart(2, '0');
const aISO = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const deISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const sumarDias = (d, n) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };
const fechaCorta = (d) => `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
const dinero = (n) => (n === null || n === undefined || Number.isNaN(Number(n))
  ? '—'
  : `$${Math.round(Number(n)).toLocaleString('es-CL')}`);

// Devuelve { desde, hasta (exclusivo), etiqueta } según el periodo elegido.
function calcularRango(periodo, { dia, semanaInicio, mes, anio }) {
  if (periodo === 'diario') {
    const d = deISO(dia);
    return { desde: d, hasta: sumarDias(d, 1), etiqueta: fechaCorta(d) };
  }
  if (periodo === 'semanal') {
    const d = deISO(semanaInicio);
    return { desde: d, hasta: sumarDias(d, 7), etiqueta: `${fechaCorta(d)} al ${fechaCorta(sumarDias(d, 6))}` };
  }
  const desde = new Date(anio, mes, 1);
  return { desde, hasta: new Date(anio, mes + 1, 1), etiqueta: `${MESES[mes]} ${anio}` };
}

function partesFecha(ts) {
  const d = ts && typeof ts.toDate === 'function' ? ts.toDate() : null;
  if (!d) return { fecha: 'Registrando…', hora: '' };
  return {
    fecha: d.toLocaleDateString('es-CL', { timeZone: ZONA_HORARIA, day: '2-digit', month: '2-digit', year: 'numeric' }),
    hora: d.toLocaleTimeString('es-CL', { timeZone: ZONA_HORARIA, hour: '2-digit', minute: '2-digit', hour12: false }),
  };
}

const CSS_REPORTE = `
.inv-rep2-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--c-textSecondary, #666); }
.inv-rep2-input { padding: 8px 10px; border-radius: 8px; border: 1px solid var(--c-border, #ddd);
  background: var(--c-surface2, #fff); color: var(--c-textPrimary, #222); font: inherit; font-size: 14px; }
.inv-rep2-row { display: flex; gap: 10px; flex-wrap: wrap; align-items: flex-end; margin: 10px 0 4px; }
.inv-rep2-error { color: #E24B4A; font-size: 13px; margin: 8px 0 0; }
.inv-rep2-kpis { display: flex; gap: 10px; flex-wrap: wrap; margin: 14px 0 10px; }
.inv-rep2-kpi { flex: 1 1 140px; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--c-border, #ddd);
  background: var(--c-surface2, #fafafa); display: flex; flex-direction: column; gap: 2px; }
.inv-rep2-kpi span { font-size: 11px; color: var(--c-textSecondary, #666); }
.inv-rep2-kpi strong { font-size: 16px; color: var(--c-textPrimary, #222); }
.inv-rep2-tablewrap { overflow-x: auto; border: 1px solid var(--c-border, #ddd); border-radius: 10px; }
.inv-rep2-table { border-collapse: collapse; width: 100%; font-size: 12.5px; color: var(--c-textPrimary, #222); }
.inv-rep2-table th { text-align: left; padding: 8px 10px; white-space: nowrap; background: var(--c-surface2, #f3f3f3);
  color: var(--c-textSecondary, #666); font-weight: 600; position: sticky; top: 0; }
.inv-rep2-table td { padding: 8px 10px; border-top: 1px solid var(--c-border, #eee); vertical-align: top; }
.inv-rep2-table td.num, .inv-rep2-table th.num { text-align: right; white-space: nowrap; }
.inv-rep2-sub { display: block; font-size: 11px; color: var(--c-textSecondary, #777); }
.inv-rep2-tipo { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600;
  background: #EAF3DE; color: #27500A; }
.inv-rep2-tipo-transferencia { background: #E6F1FB; color: #0C447C; }
.inv-rep2-tipo-devolucion { background: #FAEEDA; color: #633806; }
.inv-rep2-empty { text-align: center; padding: 24px 8px; color: var(--c-textSecondary, #777); font-size: 14px; }
.inv-rep2-actions { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
`;

// ─── PDF del reporte ─────────────────────────────────────────────────────────
// Sin librerías: se arma un documento HTML con diseño propio (A4 horizontal) y se manda a
// imprimir desde un iframe oculto; en el diálogo del navegador se elige "Guardar como PDF".
const esc = (v) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function construirHtmlReporte({ reporte, labelLocal, periodo }) {
  const generado = new Date().toLocaleString('es-CL', {
    timeZone: ZONA_HORARIA, day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });

  // Costo agrupado por proveedor (compras) u origen (transferencias recibidas)
  const porProveedor = new Map();
  reporte.filas.filter((f) => f.costoTotal !== null && f.costoTotal !== undefined).forEach((f) => {
    const a = porProveedor.get(f.origen) ?? { n: 0, total: 0 };
    a.n += 1;
    a.total += Number(f.costoTotal) || 0;
    porProveedor.set(f.origen, a);
  });

  const filas = reporte.filas.map((f) => `
    <tr>
      <td>${esc(f.fecha)}<small>${esc(f.hora)}</small></td>
      <td><b>${esc(f.producto)}</b>${f.codigo ? `<small>${esc(f.codigo)}</small>` : ''}</td>
      <td><span class="tipo tipo-${esc(f.tipo)}">${esc(TIPOS_LABEL[f.tipo] ?? f.tipo)}</span></td>
      <td class="num">${esc(f.cantidad)}</td>
      <td>${esc(f.origen)}${f.contacto ? `<small>${esc(f.contacto)}</small>` : ''}</td>
      <td class="num">${esc(dinero(f.costoUnitario))}${f.costoUnitario !== null && f.unidadCosto !== 'uds' ? `<small>por ${esc(f.unidadCosto)}</small>` : ''}</td>
      <td class="num">${esc(dinero(f.costoTotal))}</td>
      <td>${esc(f.vence || '—')}</td>
      <td>${esc(f.usuario)}</td>
    </tr>`).join('');

  const filasProv = [...porProveedor.entries()].map(([nombre, a]) => `
    <tr><td>${esc(nombre)}</td><td class="num">${a.n}</td><td class="num">${esc(dinero(a.total))}</td></tr>`).join('');

  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<title>Reporte de inventario - ${esc(labelLocal)} - ${esc(reporte.etiqueta)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1f2933; margin: 0; font-size: 11px; }
  header { display: flex; justify-content: space-between; align-items: flex-end; padding: 14px 18px; border-radius: 10px;
    background: #2C3E50; color: #fff; }
  header h1 { margin: 0; font-size: 20px; letter-spacing: .2px; }
  header p { margin: 3px 0 0; opacity: .85; font-size: 11px; }
  .meta { text-align: right; font-size: 11px; line-height: 1.5; }
  .kpis { display: flex; gap: 10px; margin: 12px 0; }
  .kpi { flex: 1; border: 1px solid #d9dee3; border-radius: 8px; padding: 9px 12px; background: #f6f8fa; }
  .kpi span { display: block; font-size: 10px; color: #667; text-transform: uppercase; letter-spacing: .4px; }
  .kpi strong { font-size: 17px; color: #2C3E50; }
  h2 { font-size: 12px; margin: 14px 0 6px; color: #2C3E50; text-transform: uppercase; letter-spacing: .5px; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  th { background: #2C3E50; color: #fff; text-align: left; padding: 7px 8px; font-size: 10px; text-transform: uppercase; letter-spacing: .3px; }
  td { padding: 6px 8px; border-bottom: 1px solid #e3e7eb; vertical-align: top; }
  tbody tr:nth-child(even) td { background: #f6f8fa; }
  tr { page-break-inside: avoid; }
  th.num, td.num { text-align: right; white-space: nowrap; }
  small { display: block; color: #778; font-size: 9.5px; margin-top: 1px; }
  .tipo { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 9.5px; font-weight: 700; background: #EAF3DE; color: #27500A; }
  .tipo-transferencia { background: #E6F1FB; color: #0C447C; }
  .tipo-devolucion { background: #FAEEDA; color: #633806; }
  .prov { width: 55%; }
  .vacio { text-align: center; padding: 30px; color: #778; font-size: 13px; }
  footer { margin-top: 14px; font-size: 9.5px; color: #889; text-align: right; }
</style></head>
<body>
  <header>
    <div>
      <h1>Reporte de inventario</h1>
      <p>Ingresos al sistema · ${esc(labelLocal)}</p>
    </div>
    <div class="meta">
      <div><b>Periodo ${esc(periodo)}:</b> ${esc(reporte.etiqueta)}</div>
      <div>Generado el ${esc(generado)}</div>
    </div>
  </header>

  <div class="kpis">
    <div class="kpi"><span>Ingresos registrados</span><strong>${reporte.resumen.ingresos}</strong></div>
    <div class="kpi"><span>Productos distintos</span><strong>${reporte.resumen.productos}</strong></div>
    <div class="kpi"><span>Total en compras</span><strong>${esc(dinero(reporte.resumen.totalCompras))}</strong></div>
  </div>

  ${reporte.filas.length === 0 ? '<p class="vacio">No hay ingresos de inventario en este periodo.</p>' : `
  <h2>Detalle de ingresos</h2>
  <table>
    <thead><tr>
      <th>Fecha</th><th>Producto</th><th>Tipo</th><th class="num">Cantidad</th><th>Proveedor / Origen</th>
      <th class="num">Costo unitario</th><th class="num">Costo total</th><th>Vence</th><th>Registrado por</th>
    </tr></thead>
    <tbody>${filas}</tbody>
  </table>

  ${porProveedor.size > 0 ? `
  <h2>Costo por proveedor / origen</h2>
  <table class="prov">
    <thead><tr><th>Proveedor / Origen</th><th class="num">Ingresos</th><th class="num">Total</th></tr></thead>
    <tbody>${filasProv}</tbody>
  </table>` : ''}`}

  <footer>Sistema de venta e inventario</footer>
</body></html>`;
}

function imprimirComoPDF(html) {
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  const quitar = () => setTimeout(() => iframe.remove(), 500);
  let impreso = false;

  iframe.onload = () => {
    // Al insertarse, el iframe dispara un primer "load" con la página en blanco: se ignora.
    // Solo se imprime cuando el informe ya está dentro, y una única vez.
    if (impreso || !iframe.contentDocument?.querySelector('header')) return;
    impreso = true;
    const w = iframe.contentWindow;
    w.onafterprint = quitar;
    w.focus();
    w.print();
    setTimeout(() => iframe.remove(), 120000);   // respaldo si el navegador no avisa el cierre
  };

  iframe.srcdoc = html;            // primero el contenido…
  document.body.appendChild(iframe); // …y recién después se inserta
}

export function FloatingReporte({
  visible,
  onClose,
  activeLocal,
  localLabels,
  onGenerarReporteRentabilidad,
}) {
  const hoy = new Date();
  const [periodo, setPeriodo] = useState('diario');   // ← hooks SIEMPRE antes del return
  const [dia, setDia] = useState(aISO(hoy));
  const [semanaInicio, setSemanaInicio] = useState(aISO(sumarDias(hoy, -6)));
  const [mes, setMes] = useState(hoy.getMonth());
  const [anio, setAnio] = useState(hoy.getFullYear());
  const [estado, setEstado] = useState('idle');       // idle | cargando | listo | error
  const [reporte, setReporte] = useState(null);       // { etiqueta, filas, resumen }
  const peticionRef = useRef(0);

  // Cualquier cambio de parámetros invalida el reporte que se estaba mostrando.
  useEffect(() => {
    peticionRef.current += 1;
    setEstado('idle');
    setReporte(null);
  }, [periodo, dia, semanaInicio, mes, anio, activeLocal]);

  if (!visible) return null;

  const hoyISO = aISO(hoy);
  const labelLocal = localLabels?.[activeLocal] ?? activeLocal;

  async function generar() {
    const id = ++peticionRef.current;
    setEstado('cargando');
    try {
      const { desde, hasta, etiqueta } = calcularRango(periodo, { dia, semanaInicio, mes, anio });
      const [movimientos, productos] = await Promise.all([
        obtenerIngresosPorRango(activeLocal, desde, hasta),
        obtenerProductosGlobales(),
      ]);
      if (id !== peticionRef.current) return;   // llegó tarde: el usuario ya cambió algo

      const porId = new Map(productos.map((p) => [p.id, p]));
      const filas = movimientos.map((m) => {
        const prod = porId.get(m.idProducto);
        const unidadBase = unidadBaseDesdeUnidadMedida(prod?.unidadMedida);
        // valorUnitario se guarda por unidad BASE (g / ml); se muestra por la unidad en que se
        // ingresa (kg / lt), igual que el formulario de reposición.
        const unitarioIngreso = m.valorUnitario === null
          ? null
          : (Number(convertirValorUnitarioAIngreso(m.valorUnitario, unidadBase)) || m.valorUnitario);
        const { fecha, hora } = partesFecha(m.fecha);
        const esCompra = m.tipoMovimiento === 'reposicion';
        return {
          id: m.id,
          fecha, hora,
          producto: prod?.nombre ?? '(producto eliminado)',
          codigo: prod?.codigoBarra ?? '',
          tipo: m.tipoMovimiento,
          cantidad: formatStock(m.cantidad, unidadBase),
          origen: esCompra
            ? nombreProveedor({ empresa: m.proveedorEmpresa, nombre: m.proveedorNombre })
            : (m.tipoMovimiento === 'transferencia' ? `Desde ${localLabels?.[m.localRelacionado] ?? m.localRelacionado ?? '—'}` : '—'),
          contacto: esCompra ? (m.proveedorNombre ?? '') : '',
          costoUnitario: unitarioIngreso,
          unidadCosto: etiquetaUnidadIngreso(unidadBase),   // 'kg' | 'lt' | 'uds'
          costoTotal: m.valorTotal,
          vence: m.fechaVencimiento ?? '',
          usuario: m.usuarioNombre ?? '—',
          idProducto: m.idProducto,
        };
      });

      setReporte({
        etiqueta,
        filas,
        resumen: {
          ingresos: filas.length,
          productos: new Set(filas.map((f) => f.idProducto)).size,
          // Compras + transferencias recibidas (las devoluciones no traen costo y suman 0).
          totalCompras: filas.reduce((acc, f) => acc + (Number(f.costoTotal) || 0), 0),
        },
      });
      setEstado('listo');
    } catch (error) {
      console.error('No se pudo generar el reporte de inventario:', error);
      if (id === peticionRef.current) setEstado('error');
    }
  }

  function descargarCSV() {
    if (!reporte) return;
    const celda = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const encabezado = ['Fecha', 'Hora', 'Producto', 'Código', 'Tipo', 'Cantidad', 'Proveedor / Origen',
      'Costo unitario', 'Unidad del costo', 'Costo total', 'Vencimiento', 'Registrado por'];
    const lineas = reporte.filas.map((f) => [
      f.fecha, f.hora, f.producto, f.codigo, TIPOS_LABEL[f.tipo] ?? f.tipo, f.cantidad, f.origen,
      f.costoUnitario === null ? '' : Math.round(f.costoUnitario), f.unidadCosto, f.costoTotal ?? '', f.vence, f.usuario,
    ]);
    const csv = [encabezado, ...lineas].map((l) => l.map(celda).join(';')).join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reporte-inventario-${activeLocal}-${periodo}-${reporte.etiqueta.replace(/[^\dA-Za-z]+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function descargarPDF() {
    if (!reporte) return;
    imprimirComoPDF(construirHtmlReporte({ reporte, labelLocal, periodo }));
  }

  const anios = Array.from({ length: 5 }, (_, i) => hoy.getFullYear() - i);
  const mesFuturo = anio === hoy.getFullYear() && mes > hoy.getMonth();

  return (
    <FloatingSheet
      visible={visible}
      onClose={onClose}
      title="Generar reporte de inventario"
      ancho={estado === 'listo' && !isMobileViewport() ? 'min(92vw, 1150px)' : undefined}
    >
      <style>{CSS_REPORTE}</style>

      <p className="inv-fl-muted-label">
        Local: {labelLocal}
      </p>

      <p className="inv-fl-section-label">PERIODO</p>

      <div className="inv-rep-pills">
        {['diario', 'semanal', 'mensual'].map(p => (
          <button
            type="button"
            key={p}
            onClick={() => setPeriodo(p)}
            className={`inv-rep-pill ${periodo === p ? 'inv-rep-pill-active' : ''}`}
          >
            {p.charAt(0).toUpperCase() + p.slice(1)}
          </button>
        ))}
      </div>

      {/* Selector de fecha según el periodo */}
      <div className="inv-rep2-row">
        {periodo === 'diario' && (
          <label className="inv-rep2-field">
            Día
            <input type="date" className="inv-rep2-input" value={dia} max={hoyISO}
              onChange={(e) => e.target.value && setDia(e.target.value)} />
          </label>
        )}

        {periodo === 'semanal' && (
          <>
            <label className="inv-rep2-field">
              Desde
              <input type="date" className="inv-rep2-input" value={semanaInicio} max={hoyISO}
                onChange={(e) => e.target.value && setSemanaInicio(e.target.value)} />
            </label>
            <label className="inv-rep2-field">
              Hasta (7 días)
              <input type="text" className="inv-rep2-input" readOnly
                value={fechaCorta(sumarDias(deISO(semanaInicio), 6))} />
            </label>
          </>
        )}

        {periodo === 'mensual' && (
          <>
            <label className="inv-rep2-field">
              Mes
              <select className="inv-rep2-input" value={mes} onChange={(e) => setMes(Number(e.target.value))}>
                {MESES.map((m, i) => <option key={m} value={i}>{m}</option>)}
              </select>
            </label>
            <label className="inv-rep2-field">
              Año
              <select className="inv-rep2-input" value={anio} onChange={(e) => setAnio(Number(e.target.value))}>
                {anios.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </label>
          </>
        )}
      </div>

      <div className="inv-rep-infobox">
        <FiInfo size={14} />
        <span>
          {periodo === 'diario' && 'Ingresos de inventario del día elegido.'}
          {periodo === 'semanal' && 'Ingresos de inventario de los 7 días que parten en la fecha elegida.'}
          {periodo === 'mensual' && 'Ingresos de inventario del mes completo elegido.'}
        </span>
      </div>

      <button
        type="button"
        className="inv-rep-genbtn"
        onClick={generar}
        disabled={estado === 'cargando' || mesFuturo}
      >
        <FiDownload size={15} />
        {estado === 'cargando' ? 'Generando…' : `Generar reporte ${periodo}`}
      </button>

      {estado === 'error' && (
        <p className="inv-rep2-error">
          No se pudo generar el reporte. Revisa la consola: si Firestore pide un índice, trae un link para crearlo.
        </p>
      )}

      {estado === 'listo' && reporte && (
        <>
          <p className="inv-fl-section-label" style={{ marginTop: 18 }}>
            INGRESOS · {labelLocal.toUpperCase()} · {reporte.etiqueta}
          </p>

          <div className="inv-rep2-kpis">
            <div className="inv-rep2-kpi"><span>Ingresos registrados</span><strong>{reporte.resumen.ingresos}</strong></div>
            <div className="inv-rep2-kpi"><span>Productos distintos</span><strong>{reporte.resumen.productos}</strong></div>
            <div className="inv-rep2-kpi"><span>Total en compras</span><strong>{dinero(reporte.resumen.totalCompras)}</strong></div>
          </div>

          {reporte.filas.length === 0 ? (
            <p className="inv-rep2-empty">No hay ingresos de inventario en este periodo.</p>
          ) : (
            <>
              <div className="inv-rep2-tablewrap">
                <table className="inv-rep2-table">
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Producto</th>
                      <th>Tipo</th>
                      <th className="num">Cantidad</th>
                      <th>Proveedor / Origen</th>
                      <th className="num">Costo unitario</th>
                      <th className="num">Costo total</th>
                      <th>Vence</th>
                      <th>Registrado por</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reporte.filas.map((f) => (
                      <tr key={f.id}>
                        <td>{f.fecha}<span className="inv-rep2-sub">{f.hora}</span></td>
                        <td>{f.producto}{f.codigo && <span className="inv-rep2-sub">{f.codigo}</span>}</td>
                        <td><span className={`inv-rep2-tipo inv-rep2-tipo-${f.tipo}`}>{TIPOS_LABEL[f.tipo] ?? f.tipo}</span></td>
                        <td className="num">{f.cantidad}</td>
                        <td>{f.origen}{f.contacto && <span className="inv-rep2-sub">{f.contacto}</span>}</td>
                        <td className="num">
                          {dinero(f.costoUnitario)}
                          {f.costoUnitario !== null && f.unidadCosto !== 'uds' && <span className="inv-rep2-sub">por {f.unidadCosto}</span>}
                        </td>
                        <td className="num">{dinero(f.costoTotal)}</td>
                        <td>{f.vence || '—'}</td>
                        <td>{f.usuario}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="inv-rep2-actions">
                <button type="button" className="inv-rep-genbtn" onClick={descargarCSV}>
                  <FiDownload size={15} />
                  Descargar CSV
                </button>
                <button type="button" className="inv-rep-genbtn" onClick={descargarPDF}>
                  <FiDownload size={15} />
                  Descargar PDF
                </button>
              </div>
            </>
          )}
        </>
      )}

      {onGenerarReporteRentabilidad && (
        <button
          type="button"
          className="inv-rep-rentabilidad-btn"
          onClick={onGenerarReporteRentabilidad}
        >
          Ver reporte de rentabilidad
        </button>
      )}
    </FloatingSheet>
  );
}

function isMobileViewport() {
  return window.innerWidth < 768;
}

// ─── Floating KPI: lista de items con toggle activo/inactivo ─────────────────
export function FloatingKPIList({ visible, onClose, title, items, renderItem }) {
  if (!visible) return null;
  return (
    <FloatingSheet visible={visible} onClose={onClose} title={title}>
      {items.length === 0
        ? <p className="inv-fl-empty">Sin elementos</p>
        : items.map(item => renderItem(item))
      }
    </FloatingSheet>
  );
}

// ─── Floating: visitan hoy (recordatorio de entrada) ─────────────────────────
export function FloatingVisitanHoy({ visible, onClose, onNoMostrarHoy, provHoy }) {
  const isMobile = useIsMobile();
  if (!visible || provHoy.length === 0) return null;

  return (
    <BlurOverlay onPress={() => {}}>
      <div
        className="inv-vhf-sheet"
        style={{ width: isMobile ? 'calc(100vw - 20px)' : 'min(65vw, 700px)', maxHeight: isMobile ? '90vh' : '80vh' }}
      >
        <div className="inv-vhf-header" style={{ padding: isMobile ? 14 : 16 }}>
          <FiTruck size={18} />
          <h2 className="inv-vhf-title">Proveedores de hoy</h2>
        </div>

        <div className="inv-vhf-list" style={{ maxHeight: isMobile ? '55vh' : 240, padding: isMobile ? 12 : 14 }}>
          {provHoy.map((p) => (
            <div key={p.id} className="inv-vhf-row">
              <div className="inv-vhf-avatar">{p.initials}</div>
              <div className="inv-vhf-info">
                <p className="inv-vhf-nombre">{p.nombre}</p>
                <p className="inv-vhf-empresa">{p.empresa}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="inv-vhf-footer" style={{ flexDirection: isMobile ? 'column' : 'row' }}>
          <button type="button" className="inv-vhf-btn inv-vhf-btn-secondary" onClick={onNoMostrarHoy}>
            No mostrar en esta sesión
          </button>
          <button type="button" className="inv-vhf-btn inv-vhf-btn-primary" onClick={onClose}>
            Entendido
          </button>
        </div>
      </div>
    </BlurOverlay>
  );
}