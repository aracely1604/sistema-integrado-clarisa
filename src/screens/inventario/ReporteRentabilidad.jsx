import { useState, useEffect, useMemo } from 'react';
import '../../css/Reportes.css';
import { FiDownload } from 'react-icons/fi';

import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';

import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

import { suscribirProductosGlobales } from '../../controllers/ProductoControl';
import { suscribirProductosLocal } from '../../controllers/LocalProductoControl';
import {
  rangoDelPeriodo,
  obtenerMovimientosPeriodo,
  calcularRentabilidad,
  evolucionRentabilidad,
} from '../../controllers/RentabilidadControl';
import {
  unidadBaseDesdeUnidadMedida,
  etiquetaUnidadIngreso,
  formatStock,
} from './gestionProductosData';

// ----------------------------------------------------
// FECHAS
// ----------------------------------------------------

const obtenerFechaLocal = () => {
  const fecha = new Date();
  const año = fecha.getFullYear();
  const mes = String(fecha.getMonth() + 1).padStart(2, '0');
  const dia = String(fecha.getDate()).padStart(2, '0');
  return `${año}-${mes}-${dia}`;
};

const obtenerSemanaActual = () => {
  const fecha = new Date();
  const dia = fecha.getDay() || 7;
  fecha.setDate(fecha.getDate() + 4 - dia);
  const año = fecha.getFullYear();
  const inicioAño = new Date(año, 0, 1);
  const numeroSemana = Math.ceil((((fecha - inicioAño) / 86400000) + 1) / 7);
  return `${año}-W${String(numeroSemana).padStart(2, '0')}`;
};

const MESES = [
  { numero: '1', nombre: 'Enero' },
  { numero: '2', nombre: 'Febrero' },
  { numero: '3', nombre: 'Marzo' },
  { numero: '4', nombre: 'Abril' },
  { numero: '5', nombre: 'Mayo' },
  { numero: '6', nombre: 'Junio' },
  { numero: '7', nombre: 'Julio' },
  { numero: '8', nombre: 'Agosto' },
  { numero: '9', nombre: 'Septiembre' },
  { numero: '10', nombre: 'Octubre' },
  { numero: '11', nombre: 'Noviembre' },
  { numero: '12', nombre: 'Diciembre' },
];

// ----------------------------------------------------
// FORMATOS
// ----------------------------------------------------

const formatoPesos = (valor) =>
  new Intl.NumberFormat('es-CL', {
    style: 'currency',
    currency: 'CLP',
    maximumFractionDigits: 0,
  }).format(Math.round(valor || 0));

const formatoCompacto = (valor) => {
  const abs = Math.abs(valor);
  if (abs >= 1000000) return `$${(valor / 1000000).toFixed(1)}M`;
  if (abs >= 1000) return `$${Math.round(valor / 1000)}k`;
  return `$${valor}`;
};

const formatoPorcentaje = (valor) =>
  valor === null || valor === undefined ? '—' : `${Number(valor).toFixed(1)}%`;

// "kg" / "lt" / "ud" según la unidad base del producto
const etiquetaUnidad = (unidadBase) =>
  unidadBase === 'uds' ? 'ud' : etiquetaUnidadIngreso(unidadBase);

const recortar = (texto, max = 10) =>
  texto.length > max ? `${texto.slice(0, max - 1)}…` : texto;

const claseValor = (valor) => (valor < 0 ? 'valor-negativo' : 'valor-positivo');

// ----------------------------------------------------
// TOOLTIP
// ----------------------------------------------------

function TooltipReporte({ active, payload, label, formato = formatoPesos }) {
  if (!active || !payload || !payload.length) return null;

  return (
    <div className="reporte-tooltip">
      <strong>{label}</strong>
      {payload.map((item, index) => (
        <div key={index}>
          {item.name}: {formato(item.value)}
        </div>
      ))}
    </div>
  );
}

// ====================================================
// COMPONENTE
// ====================================================

export default function ReporteRentabilidad({ activeLocal, localLabels }) {
  // ---------------- estados de filtros ----------------
  const [periodo, setPeriodo] = useState('Diario');
  const [fecha, setFecha] = useState(obtenerFechaLocal());
  const [semana, setSemana] = useState(obtenerSemanaActual());
  const [mesSeleccionado, setMesSeleccionado] = useState(String(new Date().getMonth() + 1));
  const [añoSeleccionado, setAñoSeleccionado] = useState(String(new Date().getFullYear()));

  // ---------------- datos ----------------
  const [productosGlobales, setProductosGlobales] = useState([]);
  const [productosLocal, setProductosLocal] = useState([]);
  const [movimientos, setMovimientos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');

  const local = localLabels?.[activeLocal] ?? 'Local';

  const añoActual = new Date().getFullYear();
  const años = [añoActual - 2, añoActual - 1, añoActual, añoActual + 1];

  const cambiarPeriodo = (nuevoPeriodo) => {
    setPeriodo(nuevoPeriodo);

    if (nuevoPeriodo === 'Diario') setFecha(obtenerFechaLocal());
    if (nuevoPeriodo === 'Semanal') setSemana(obtenerSemanaActual());
    if (nuevoPeriodo === 'Mensual') {
      const ahora = new Date();
      setMesSeleccionado(String(ahora.getMonth() + 1));
      setAñoSeleccionado(String(ahora.getFullYear()));
    }
  };

  // ----------------------------------------------------
  // CARGA DE DATOS
  // ----------------------------------------------------

  // Catálogo global (nombre y unidad) y productos del local (precio de venta)
  useEffect(() => {
    const cancelar = suscribirProductosGlobales(setProductosGlobales);
    return () => cancelar?.();
  }, []);

  useEffect(() => {
    const cancelar = suscribirProductosLocal(activeLocal, setProductosLocal);
    return () => cancelar?.();
  }, [activeLocal]);

  // Intervalo [desde, hasta) del período elegido
  const rango = useMemo(
    () => rangoDelPeriodo({
      periodo, fecha, semana, mes: mesSeleccionado, anio: añoSeleccionado,
    }),
    [periodo, fecha, semana, mesSeleccionado, añoSeleccionado],
  );
  const rangoValido = !Number.isNaN(rango.desde.getTime());

  // Movimientos de stock del local en ese intervalo
  useEffect(() => {
    if (!rangoValido) {
      setMovimientos([]);
      setCargando(false);
      return undefined;
    }

    let cancelado = false;
    setCargando(true);
    setError('');

    obtenerMovimientosPeriodo(activeLocal, rango.desde, rango.hasta)
      .then((lista) => { if (!cancelado) setMovimientos(lista); })
      .catch((err) => {
        console.error('[rentabilidad] No se pudieron cargar los movimientos:', err);
        if (!cancelado) {
          setMovimientos([]);
          setError('No se pudieron cargar los movimientos de stock. Intenta nuevamente.');
        }
      })
      .finally(() => { if (!cancelado) setCargando(false); });

    return () => { cancelado = true; };
  }, [activeLocal, rango, rangoValido]);

  // ----------------------------------------------------
  // CÁLCULOS
  // ----------------------------------------------------

  // idProducto → nombre, unidad base y precio de venta en ESTE local
  const infoProductos = useMemo(() => {
    const globalesPorId = new Map(productosGlobales.map((p) => [p.id, p]));
    return new Map(productosLocal.map((lp) => {
      const global = globalesPorId.get(lp.idProducto);
      return [lp.idProducto, {
        nombre: global?.nombre ?? 'Producto sin datos en catálogo',
        unidadBase: unidadBaseDesdeUnidadMedida(global?.unidadMedida),
        precioVenta: lp.precioVenta,
      }];
    }));
  }, [productosGlobales, productosLocal]);

  const { filas, totales } = useMemo(
    () => calcularRentabilidad(movimientos, infoProductos),
    [movimientos, infoProductos],
  );

  const evolucion = useMemo(
    () => (rangoValido
      ? evolucionRentabilidad(movimientos, infoProductos, { periodo, ...rango })
      : []),
    [movimientos, infoProductos, periodo, rango, rangoValido],
  );

  const validas = filas.filter((f) => !f.incompleto);
  const sinDatos = !cargando && validas.length === 0;

  const productoMasRentable = validas[0];   // ya vienen ordenadas por ganancia
  const productoMayorMargen = [...validas]
    .filter((f) => f.margenUnitario !== null)
    .sort((a, b) => b.margenUnitario - a.margenUnitario)[0];

  // Gráficos: los 8 productos con más ganancia
  const top = validas.slice(0, 8);

  const datosMargen = top
    .filter((f) => f.margen !== null)
    .map((f) => ({ nombre: f.nombre, margen: Number(f.margen.toFixed(1)) }));

  const datosComparacion = top
    .filter((f) => f.costoUnitario !== null && f.precioVenta > 0)
    .map((f) => ({
      nombre: f.nombre,
      costo: Math.round(f.costoUnitario),
      venta: f.precioVenta,
    }));

  // ----------------------------------------------------
  // DESCARGA PDF
  // ----------------------------------------------------

  const descargarReporte = () => {
    const doc = new jsPDF();
    const nombreLocal = local;

    const gris = [107, 114, 128];
    const verde = [22, 163, 74];
    const grisTexto = [75, 85, 99];
    const grisBorde = [229, 231, 235];

    // Encabezado
    doc.setTextColor(31, 41, 55);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(21);
    doc.text('Reporte de Rentabilidad', 14, 16);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(107, 114, 128);
    doc.text('Estimación a partir de costos de reposición, transferencias y mermas', 14, 24);

    // Local y período
    doc.setTextColor(...grisTexto);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(nombreLocal, 14, 47);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(`Periodo: ${periodo}`, 14, 54);
    if (periodo === 'Diario') doc.text(`Fecha: ${fecha}`, 14, 60);
    if (periodo === 'Semanal') doc.text(`Semana: ${semana}`, 14, 60);
    if (periodo === 'Mensual') doc.text(`Mes: ${mesSeleccionado}/${añoSeleccionado}`, 14, 60);

    // Tarjetas
    const dibujarTarjetas = (items, y, alto) => {
      const ancho = 43;
      const espacio = 5;
      items.forEach((item, i) => {
        const x = 14 + (ancho + espacio) * i;
        doc.setFillColor(250, 250, 251);
        doc.setDrawColor(...grisBorde);
        doc.roundedRect(x, y, ancho, alto, 3, 3, 'FD');
        doc.setFillColor(...gris);
        doc.roundedRect(x, y, ancho, 3, 1.5, 1.5, 'F');

        doc.setTextColor(...grisTexto);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.text(item.titulo, x + 5, y + 10);

        doc.setTextColor(31, 41, 55);
        doc.setFontSize(10);
        doc.text(item.valor, x + 5, y + alto - 6);
      });
    };

    dibujarTarjetas([
      { titulo: 'INGRESO ESTIMADO', valor: formatoPesos(totales.ingresoEstimado) },
      { titulo: 'GASTO DEL PERIODO', valor: formatoPesos(totales.gastoNeto) },
      { titulo: 'RENTABILIDAD', valor: formatoPesos(totales.ganancia) },
      { titulo: 'MARGEN', valor: `${totales.margen.toFixed(1)}%` },
    ], 70, 27);

    // Desglose de costos
    doc.setTextColor(31, 41, 55);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Desglose de costos', 14, 108);

    dibujarTarjetas([
      { titulo: 'REPOSICIONES', valor: formatoPesos(totales.costoRepo) },
      { titulo: 'TRANSF. RECIBIDAS', valor: formatoPesos(totales.costoTransIn) },
      { titulo: 'TRANSF. ENVIADAS', valor: `-${formatoPesos(totales.costoTransOut)}` },
      { titulo: 'MERMAS', valor: formatoPesos(totales.costoMerma) },
    ], 112, 22);

    // Tabla
    doc.setTextColor(31, 41, 55);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('Detalle de rentabilidad por producto', 14, 148);

    const filasPdf = filas.map((f) => [
      f.nombre,
      f.costoUnitario !== null ? `${formatoPesos(f.costoUnitario)} / ${etiquetaUnidad(f.unidadBase)}` : 'Sin costo',
      `${formatoPesos(f.precioVenta)} / ${etiquetaUnidad(f.unidadBase)}`,
      f.incompleto ? '-' : formatoPesos(f.gastoNeto),
      formatoPesos(f.costoMerma),
      f.incompleto ? '-' : formatoPesos(f.ingresoEstimado),
      f.incompleto ? '-' : formatoPesos(f.ganancia),
      f.incompleto ? '-' : formatoPorcentaje(f.margen),
    ]);

    autoTable(doc, {
      startY: 154,
      head: [['Producto', 'Costo unit.', 'Precio venta', 'Gasto', 'Merma', 'Ingreso est.', 'Ganancia', 'Margen']],
      body: filasPdf,
      theme: 'plain',
      styles: {
        font: 'helvetica',
        fontSize: 7.5,
        textColor: [55, 65, 81],
        cellPadding: 3,
        lineColor: grisBorde,
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: [243, 244, 246],
        textColor: [31, 41, 55],
        fontStyle: 'bold',
        halign: 'center',
      },
      alternateRowStyles: { fillColor: [249, 250, 251] },
      columnStyles: {
        0: { halign: 'left' },
        1: { halign: 'right' },
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right' },
        6: { halign: 'right' },
        7: { halign: 'center' },
      },
    });

    // Resumen final
    const alturaPagina = doc.internal.pageSize.height;
    let resumenY = (doc.lastAutoTable?.finalY || 160) + 14;
    if (resumenY + 50 > alturaPagina - 20) {
      doc.addPage();
      resumenY = 20;
    }

    doc.setFillColor(240, 253, 244);
    doc.setDrawColor(187, 247, 208);
    doc.roundedRect(14, resumenY, 182, 28, 3, 3, 'FD');

    doc.setTextColor(...verde);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('Rentabilidad total estimada', 21, resumenY + 11);

    doc.setTextColor(31, 41, 55);
    doc.setFontSize(15);
    doc.text(formatoPesos(totales.ganancia), 21, resumenY + 21);

    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`Margen: ${totales.margen.toFixed(1)}%`, 120, resumenY + 14);
    doc.text(`Retorno sobre el gasto: ${totales.roi.toFixed(1)}%`, 120, resumenY + 21);

    // Notas
    doc.setTextColor(107, 114, 128);
    doc.setFontSize(7.5);
    const nota = doc.splitTextToSize(
      'Estimación: supone que lo ingresado en el periodo (reposiciones y transferencias recibidas), '
      + 'menos mermas y transferencias enviadas, se vende al precio de venta actual. No usa ventas reales.',
      182,
    );
    doc.text(nota, 14, resumenY + 36);

    if (totales.productosIncompletos > 0) {
      doc.setTextColor(180, 83, 9);
      doc.text(
        `${totales.productosIncompletos} producto(s) con movimientos sin costo registrado no se incluyen en los totales.`,
        14,
        resumenY + 36 + nota.length * 3.5 + 3,
      );
    }

    // Pie de página
    doc.setDrawColor(...grisBorde);
    doc.line(14, alturaPagina - 18, 196, alturaPagina - 18);
    doc.setTextColor(107, 114, 128);
    doc.setFontSize(8);
    doc.text(`Reporte generado el ${new Date().toLocaleDateString('es-CL')}`, 14, alturaPagina - 10);
    doc.text(local, 196, alturaPagina - 10, { align: 'right' });

    // Nombre del archivo
    const nombreLocalArchivo = local
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, '_')
      .replace(/[^a-zA-Z0-9_]/g, '');

    let periodoArchivo = '';
    if (periodo === 'Diario') periodoArchivo = fecha;
    if (periodo === 'Semanal') periodoArchivo = semana.replace(/\s+/g, '_');
    if (periodo === 'Mensual') periodoArchivo = `${mesSeleccionado}-${añoSeleccionado}`;

    doc.save(`Rentabilidad_${nombreLocalArchivo}_${periodoArchivo}.pdf`);
  };

  // ====================================================
  // RENDER
  // ====================================================

  return (
    <div className="reporte-rentabilidad">

      {/* ENCABEZADO */}
      <div className="reporte-header">
        <div>
          <span className="reporte-subtitulo">Reporte de inventario</span>
          <h1>Rentabilidad</h1>
          <p>{local}</p>
        </div>

        <button
          className="btn-descargar"
          onClick={descargarReporte}
          disabled={cargando}
        >
          <FiDownload />
          Descargar Reporte
        </button>
      </div>

      {/* FILTROS */}
      <div className="reporte-filtros">

        <div className="filtro-grupo">
          <label>Período</label>
          <select value={periodo} onChange={(e) => cambiarPeriodo(e.target.value)}>
            <option value="Diario">Diario</option>
            <option value="Semanal">Semanal</option>
            <option value="Mensual">Mensual</option>
          </select>
        </div>

        {periodo === 'Diario' && (
          <div className="filtro-grupo">
            <label>Fecha</label>
            <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </div>
        )}

        {periodo === 'Semanal' && (
          <div className="filtro-grupo">
            <label>Semana</label>
            <input type="week" value={semana} onChange={(e) => setSemana(e.target.value)} />
          </div>
        )}

        {periodo === 'Mensual' && (
          <>
            <div className="filtro-grupo">
              <label>Mes</label>
              <select value={mesSeleccionado} onChange={(e) => setMesSeleccionado(e.target.value)}>
                {MESES.map((mes) => (
                  <option key={mes.numero} value={mes.numero}>{mes.nombre}</option>
                ))}
              </select>
            </div>

            <div className="filtro-grupo">
              <label>Año</label>
              <select value={añoSeleccionado} onChange={(e) => setAñoSeleccionado(e.target.value)}>
                {años.map((año) => (
                  <option key={año} value={año}>{año}</option>
                ))}
              </select>
            </div>
          </>
        )}

      </div>

      {/* AVISOS */}
      {error && <div className="reporte-aviso reporte-aviso-error">{error}</div>}

      {totales.productosIncompletos > 0 && (
        <div className="reporte-aviso reporte-aviso-alerta">
          {totales.productosIncompletos === 1
            ? '1 producto tiene'
            : `${totales.productosIncompletos} productos tienen`}{' '}
          movimientos sin costo registrado ({totales.movimientosSinCosto}). No se incluyen en los totales
          porque inflarían la ganancia; aparecen al final de la tabla marcados como “Sin costo”.
        </div>
      )}

      {/* KPIs */}
      <div className="kpi-grid">

        <div className="kpi-card kpi-ventas">
          <span>Ingreso estimado</span>
          <strong>{formatoPesos(totales.ingresoEstimado)}</strong>
          <small>Si lo ingresado se vende al precio actual</small>
        </div>

        <div className="kpi-card kpi-costos">
          <span>Gasto del período</span>
          <strong>{formatoPesos(totales.gastoNeto)}</strong>
          <small>Reposiciones y transferencias, neto</small>
        </div>

        <div className="kpi-card kpi-rentabilidad">
          <span>Rentabilidad</span>
          <strong>{formatoPesos(totales.ganancia)}</strong>
          <small>Ganancia estimada · retorno {totales.roi.toFixed(1)}% sobre el gasto</small>
        </div>

        <div className="kpi-card kpi-margen">
          <span>Margen</span>
          <strong>{totales.margen.toFixed(1)}%</strong>
          <small>Margen sobre el ingreso estimado</small>
        </div>

      </div>

      {/* DESGLOSE DE COSTOS */}
      <div className="kpi-grid kpi-grid-desglose">

        <div className="kpi-card">
          <span>Reposiciones</span>
          <strong>{formatoPesos(totales.costoRepo)}</strong>
          <small>Compras a proveedores</small>
        </div>

        <div className="kpi-card">
          <span>Transf. recibidas</span>
          <strong>{formatoPesos(totales.costoTransIn)}</strong>
          <small>Stock que llegó de otros locales</small>
        </div>

        <div className="kpi-card">
          <span>Transf. enviadas</span>
          <strong>−{formatoPesos(totales.costoTransOut)}</strong>
          <small>Se descuenta: ya no es de este local</small>
        </div>

        <div className="kpi-card">
          <span>Mermas</span>
          <strong>{formatoPesos(totales.costoMerma)}</strong>
          <small>Pérdida incluida en el gasto</small>
        </div>

      </div>

      <p className="reporte-nota">
        Estimación a partir de los movimientos de stock del período y el precio de venta actual de cada
        producto. No usa las ventas reales.
      </p>

      {cargando && <div className="reporte-vacio">Cargando movimientos…</div>}

      {sinDatos && !error && (
        <div className="reporte-vacio">
          No hay reposiciones ni transferencias con costo en este período para {local}.
        </div>
      )}

      {!cargando && validas.length > 0 && (
        <>
          {/* GRÁFICOS */}
          <div className="reportes-graficos">

            <div className="grafico-card">
              <div className="grafico-header">
                <div>
                  <h2>Margen por producto</h2>
                  <p>Porcentaje de ganancia sobre el ingreso estimado</p>
                </div>
              </div>

              <div className="grafico-contenedor">
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={datosMargen} margin={{ top: 10, right: 10, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="nombre" interval={0} tick={{ fontSize: 11 }} tickFormatter={(n) => recortar(n)} />
                    <YAxis tick={{ fontSize: 11 }} tickFormatter={(valor) => `${valor}%`} />
                    <Tooltip content={<TooltipReporte formato={(v) => `${v}%`} />} />
                    <Bar dataKey="margen" name="Margen" fill="#64748B" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="grafico-card">
              <div className="grafico-header">
                <div>
                  <h2>Costo vs. venta</h2>
                  <p>Costo promedio de compra y precio de venta (por kg, lt o unidad)</p>
                </div>
              </div>

              <div className="grafico-contenedor">
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={datosComparacion} margin={{ top: 10, right: 10, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="nombre" interval={0} tick={{ fontSize: 11 }} tickFormatter={(n) => recortar(n)} />
                    <YAxis tick={{ fontSize: 11 }} tickFormatter={formatoCompacto} />
                    <Tooltip content={<TooltipReporte />} />
                    <Legend />
                    <Bar dataKey="costo" name="Costo" fill="#94A3B8" radius={[5, 5, 0, 0]} />
                    <Bar dataKey="venta" name="Venta" fill="#334155" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

          </div>

          {/* PRODUCTOS DESTACADOS */}
          <div className="destacados-grid">

            {productoMasRentable && (
              <div className="destacado-card">
                <span className="destacado-label">Producto más rentable</span>
                <h3>{productoMasRentable.nombre}</h3>
                <strong>{formatoPesos(productoMasRentable.ganancia)}</strong>
                <p>Ganancia estimada en el período</p>
              </div>
            )}

            {productoMayorMargen && (
              <div className="destacado-card">
                <span className="destacado-label">Mayor margen unitario</span>
                <h3>{productoMayorMargen.nombre}</h3>
                <strong>
                  {formatoPesos(productoMayorMargen.margenUnitario)} / {etiquetaUnidad(productoMayorMargen.unidadBase)}
                </strong>
                <p>Precio de venta menos costo promedio de compra</p>
              </div>
            )}

          </div>

          {/* EVOLUCIÓN */}
          <div className="grafico-card grafico-evolucion">
            <div className="grafico-header">
              <div>
                <h2>Evolución de la rentabilidad</h2>
                <p>Ganancia estimada según cuándo ocurrió cada movimiento</p>
              </div>
            </div>

            <div className="grafico-contenedor">
              <ResponsiveContainer width="100%" height={260}>
                <LineChart data={evolucion} margin={{ top: 10, right: 15, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="periodo" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={formatoCompacto} />
                  <Tooltip content={<TooltipReporte />} />
                  <Line
                    type="monotone"
                    dataKey="rentabilidad"
                    name="Rentabilidad"
                    stroke="#7c3aed"
                    strokeWidth={3}
                    dot={{ r: 4 }}
                    activeDot={{ r: 6 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}

      {/* TABLA */}
      {!cargando && filas.length > 0 && (
        <div className="tabla-reporte tabla-ancha">

          <div className="tabla-header">
            <div>
              <h2>Detalle de productos</h2>
              <p>Costos de reposición, transferencia y merma frente al precio de venta</p>
            </div>
          </div>

          <div className="tabla-scroll">
            <table>
              <thead>
                <tr>
                  <th>Producto</th>
                  <th>Ingresado</th>
                  <th>Costo unit.</th>
                  <th>Precio venta</th>
                  <th>Margen unit.</th>
                  <th>Reposición</th>
                  <th>Transf. recibida</th>
                  <th>Transf. enviada</th>
                  <th>Merma</th>
                  <th>Ingreso est.</th>
                  <th>Ganancia</th>
                  <th>Margen</th>
                </tr>
              </thead>

              <tbody>
                {filas.map((f) => {
                  const unidad = etiquetaUnidad(f.unidadBase);
                  return (
                    <tr key={f.idProducto} className={f.incompleto ? 'fila-incompleta' : ''}>
                      <td><strong>{f.nombre}</strong></td>
                      <td>{formatStock(f.unidadesIngresadas, f.unidadBase)}</td>
                      <td>
                        {f.costoUnitario !== null
                          ? `${formatoPesos(f.costoUnitario)} / ${unidad}`
                          : 'Sin costo'}
                      </td>
                      <td>{formatoPesos(f.precioVenta)} / {unidad}</td>
                      <td className={f.margenUnitario !== null ? claseValor(f.margenUnitario) : ''}>
                        {f.margenUnitario !== null ? `${formatoPesos(f.margenUnitario)} / ${unidad}` : '—'}
                      </td>
                      <td>{formatoPesos(f.costoRepo)}</td>
                      <td>{formatoPesos(f.costoTransIn)}</td>
                      <td>{f.costoTransOut > 0 ? `−${formatoPesos(f.costoTransOut)}` : formatoPesos(0)}</td>
                      <td>{formatoPesos(f.costoMerma)}</td>
                      <td>{f.incompleto ? '—' : formatoPesos(f.ingresoEstimado)}</td>
                      <td className={f.incompleto ? '' : claseValor(f.ganancia)}>
                        {f.incompleto ? '—' : <strong>{formatoPesos(f.ganancia)}</strong>}
                      </td>
                      <td>{f.incompleto ? '—' : formatoPorcentaje(f.margen)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

        </div>
      )}

    </div>
  );
}