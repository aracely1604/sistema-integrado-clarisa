import React, { useEffect, useRef, useState } from 'react';
import { collection, doc, getDocs, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import jsPDF from 'jspdf';
import { useNavigate } from 'react-router-dom';
import { db } from '../firebase';
import { Joyride, ACTIONS, EVENTS } from 'react-joyride';
import { useAuth } from '../controllers/AuthContext';
import { localesDeUsuario, normalizarRol } from '../models/authModel';
import '../styles/views/admin.css';

const locales = [
  { id: 'almacen', nombre: 'Almacén' },
  { id: 'cafeteria', nombre: 'Cafetería' },
  { id: 'comidaRapida', nombre: 'Comida Rápida' },
];


const metodosPago = [
  { id: 'debito', nombre: 'Débito' },
  { id: 'efectivo', nombre: 'Efectivo' },
  { id: 'transferencia', nombre: 'Transferencia' },
  { id: 'junaeb', nombre: 'Junaeb' },
  { id: 'pluxe', nombre: 'Pluxe' },
];

const normalizarLocal = (venta) => {
  const valor = String(venta.local || venta.modulo || venta.sucursal || '').toLowerCase();
  if (valor.includes('caf')) return 'cafeteria';
  if (valor.includes('comida') || valor.includes('rapida') || valor.includes('rapido')) return 'comidaRapida';
  return 'almacen';
};

const normalizarMetodoPago = (venta) => {
  const valor = String(venta.metodoPago || venta.metodo || venta.pago || '').toLowerCase();
  if (valor.includes('efectivo')) return 'efectivo';
  if (valor.includes('transfer')) return 'transferencia';
  if (valor.includes('junaeb')) return 'junaeb';
  if (valor.includes('pluxe')) return 'pluxe';
  return 'debito';
};

const obtenerFechaVenta = (venta) => {
  const valorFecha = venta.fecha || venta.createdAt || venta.date || venta.dia;
  const fecha = valorFecha?.toDate?.() || (valorFecha?.seconds ? new Date(valorFecha.seconds * 1000) : valorFecha ? new Date(valorFecha) : new Date());
  return Number.isNaN(fecha.getTime()) ? new Date() : fecha;
};

const obtenerInicioSemana = (fecha) => {
  const inicio = new Date(fecha);
  const dia = inicio.getDay() || 7;
  inicio.setDate(inicio.getDate() - dia + 1);
  inicio.setHours(0, 0, 0, 0);
  return inicio;
};

const formatearPeriodo = (fecha, periodo) => {
  if (periodo === 'semanal') {
    const inicio = obtenerInicioSemana(fecha);
    return `Sem ${inicio.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit' })}`;
  }

  return fecha.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit' });
};

const clavePeriodo = (fecha, periodo) => {
  const claveFecha = fechaClaveChile(fecha);
  if (periodo === 'semanal') return fechaClaveChile(obtenerInicioSemana(new Date(`${claveFecha}T12:00:00`)));
  return claveFecha;
};

const obtenerMonto = (venta) => Number(venta.total || venta.monto || venta.valor || 0);

const formatearFechaHora = (valor) => {
  const fecha = valor?.toDate?.() || (valor?.seconds ? new Date(valor.seconds * 1000) : valor ? new Date(valor) : new Date());
  return fecha.toLocaleString('es-CL', {
    dateStyle: 'short',
    timeStyle: 'medium',
  });
};

const unirPorId = (localesGuardados, remotos) => {
  const mapa = new Map();
  localesGuardados.forEach((item) => mapa.set(item.id, item));
  remotos.forEach((item) => mapa.set(item.id, item));
  return [...mapa.values()];
};

const claveCaja = (caja) => caja.id || caja.cajaId || [caja.local, caja.usuario || caja.uid, caja.abiertaDesde || caja.fecha || 'sin-fecha'].join('::');
const cajaEstaAbierta = (caja) => {
  const estado = String(caja.estado || '').trim().toLowerCase();
  return !['cerrada', 'cerrado', 'finalizada', 'finalizado'].includes(estado)
    && caja.activa !== false
    && caja.abierta !== false;
};
const unirCajas = (localesGuardados, remotas) => {
  const mapa = new Map();
  localesGuardados.forEach((caja) => mapa.set(claveCaja(caja), caja));
  remotas.forEach((caja) => mapa.set(claveCaja(caja), caja));
  return [...mapa.values()];
};

const prepararSeries = (ventas, periodo, desde = '', hasta = '') => {
  const grupos = new Map();

  ventas.forEach((venta) => {
    const fecha = obtenerFechaVenta(venta);
    const clave = clavePeriodo(fecha, periodo);
    const actual = grupos.get(clave) || {
      clave,
      fecha,
      etiqueta: formatearPeriodo(fecha, periodo),
      almacen: 0,
      cafeteria: 0,
      comidaRapida: 0,
      total: 0,
    };
    const local = normalizarLocal(venta);
    const monto = obtenerMonto(venta);

    actual[local] += monto;
    actual.total += monto;
    grupos.set(clave, actual);
  });

  if (periodo !== 'diario' || !desde || !hasta) return [...grupos.values()].sort((a, b) => a.clave.localeCompare(b.clave)).slice(-8);
  const serie = [];
  for (const cursor = new Date(`${desde}T12:00:00`); cursor <= new Date(`${hasta}T12:00:00`); cursor.setDate(cursor.getDate() + 1)) {
    const clave = fechaClaveChile(cursor);
    const fecha = new Date(`${clave}T12:00:00`);
    serie.push(grupos.get(clave) || { clave, fecha, etiqueta: formatearPeriodo(fecha, periodo), almacen: 0, cafeteria: 0, comidaRapida: 0, total: 0 });
  }
  return serie;
};

const prepararSeriesMetodosPago = (ventas, periodo, desde = '', hasta = '') => {
  const grupos = new Map();

  ventas.forEach((venta) => {
    const fecha = obtenerFechaVenta(venta);
    const clave = clavePeriodo(fecha, periodo);
    const actual = grupos.get(clave) || {
      clave,
      fecha,
      etiqueta: formatearPeriodo(fecha, periodo),
      debito: 0,
      efectivo: 0,
      transferencia: 0,
      junaeb: 0,
      pluxe: 0,
    };
    const metodo = normalizarMetodoPago(venta);

    actual[metodo] += obtenerMonto(venta);
    grupos.set(clave, actual);
  });

  if (periodo !== 'diario' || !desde || !hasta) return [...grupos.values()].sort((a, b) => a.clave.localeCompare(b.clave)).slice(-8);
  const serie = [];
  for (const cursor = new Date(`${desde}T12:00:00`); cursor <= new Date(`${hasta}T12:00:00`); cursor.setDate(cursor.getDate() + 1)) {
    const clave = fechaClaveChile(cursor);
    const fecha = new Date(`${clave}T12:00:00`);
    serie.push(grupos.get(clave) || { clave, fecha, etiqueta: formatearPeriodo(fecha, periodo), debito: 0, efectivo: 0, transferencia: 0, junaeb: 0, pluxe: 0 });
  }
  return serie;
};

const fechaClaveChile = (valor) => {
  if (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor)) return valor;
  const fecha = valor?.toDate?.() || (valor?.seconds ? new Date(valor.seconds * 1000) : valor instanceof Date ? valor : new Date(valor || Date.now()));
  return Number.isNaN(fecha.getTime()) ? '' : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(fecha);
};

const coincidePeriodoReporte = (valorFecha, { periodo, fecha, mes, anio }) => {
  const clave = fechaClaveChile(valorFecha);
  if (!clave) return false;
  if (periodo === 'mensual') return !mes || clave.slice(0, 7) === mes;
  if (periodo === 'anual') return !anio || Number(clave.slice(0, 4)) === Number(anio);
  if (periodo === 'semanal') {
    if (!fecha) return true;
    return fechaClaveChile(obtenerInicioSemana(new Date(`${clave}T12:00:00`)))
      === fechaClaveChile(obtenerInicioSemana(new Date(`${fecha}T12:00:00`)));
  }
  return !fecha || clave === fecha;
};

const prepararSerieAutoconsumosDiarios = (registros, desde = '', hasta = '') => {
  const grupos = new Map();
  const hoy = fechaClaveChile(new Date());
  const fechaFin = new Date(`${hasta || hoy}T12:00:00`);
  const ultimoDiaVisible = Number.isNaN(fechaFin.getTime()) ? new Date(`${hoy}T12:00:00`) : fechaFin;
  const fechaInicio = new Date(`${desde || hoy}T12:00:00`);
  if (!desde) fechaInicio.setDate(fechaInicio.getDate() - 6);
  const primerDiaVisible = Number.isNaN(fechaInicio.getTime()) ? new Date(`${hoy}T12:00:00`) : fechaInicio;

  registros.forEach((registro) => {
    const clave = fechaClaveChile(registro.fecha || registro.createdAt || registro.date || registro.dia);
    if (!clave || clave < fechaClaveChile(primerDiaVisible) || clave > fechaClaveChile(ultimoDiaVisible)) return;
    const fecha = new Date(`${clave}T12:00:00`);
    const actual = grupos.get(clave) || { clave, etiqueta: fecha.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit' }), total: 0 };
    actual.total += Number(registro.total || 0);
    grupos.set(clave, actual);
  });

  const serie = [];
  for (const cursor = new Date(primerDiaVisible); cursor <= ultimoDiaVisible; cursor.setDate(cursor.getDate() + 1)) {
    const clave = fechaClaveChile(cursor);
    const fecha = new Date(`${clave}T12:00:00`);
    serie.push(grupos.get(clave) || { clave, etiqueta: fecha.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit' }), total: 0 });
  }
  return serie;
};

const nombreLocalReporte = (localId, etiquetaGeneral = 'Los 3 locales') => {
  if (localId === 'todos') return etiquetaGeneral;
  return locales.find((local) => local.id === localId)?.nombre || 'Local';
};

const nombrePeriodoReporte = (periodo) => {
  const nombres = {
    diario: 'Diario',
    semanal: 'Semanal',
    mensual: 'Mensual',
    anual: 'Anual',
  };
  return nombres[periodo] || 'General';
};

const limpiarTextoPDF = (valor, max = 26) => {
  const texto = String(valor || '-');
  return texto.length > max ? `${texto.slice(0, max - 3)}...` : texto;
};

const obtenerNombreUsuarioVenta = (venta, usuariosPorCorreo) => {
  const nombreCompleto = [venta.nombreUsuario || venta.nombre, venta.apellidoUsuario || venta.apellido].filter(Boolean).join(' ');
  const usuarioEncontrado = usuariosPorCorreo.get(String(venta.usuario || '').toLowerCase());
  const nombreDesdeUsuario = usuarioEncontrado
    ? [usuarioEncontrado.nombre, usuarioEncontrado.apellido].filter(Boolean).join(' ')
    : '';
  return venta.usuarioNombre || nombreCompleto || nombreDesdeUsuario || venta.usuario || '-';
};

function Barras({ datos, campos }) {
  const maximo = Math.max(1, ...datos.flatMap((dato) => campos.map((campo) => dato[campo.id] || 0)));
  const intervaloBase = maximo <= 10000 ? 1000 : 10000;
  const intervalo = intervaloBase * Math.max(1, Math.ceil(maximo / (intervaloBase * 10)));
  const topeEscala = Math.ceil(maximo / intervalo) * intervalo;
  const marcasEscala = [];
  for (let valor = topeEscala; valor >= 0; valor -= intervalo) marcasEscala.push(valor);

  if (datos.length === 0) {
    return <p className="muted chart-empty">Aún no hay ventas registradas para mostrar.</p>;
  }

  return (
    <div className="chart-plot">
      <small className="chart-axis-note">Montos en miles de pesos chilenos</small>
      <div className="chart-axis-money" aria-label={`Escala vertical en miles de pesos; intervalo de ${intervalo / 1000} mil pesos`}>
        {marcasEscala.map((valor) => <span key={valor}>{valor === 0 ? '$0' : `$${(valor / 1000).toLocaleString('es-CL')} mil`}</span>)}
      </div>
      <div className="bar-chart">
        <div className="chart-gridlines" aria-hidden="true">
          {marcasEscala.map((valor) => <span key={valor} />)}
        </div>
        {datos.map((dato) => {
          const totalGrupo = campos.reduce((suma, campo) => suma + Number(dato[campo.id] || 0), 0);
          const maximoGrupo = Math.max(0, ...campos.map((campo) => Number(dato[campo.id] || 0)));
          const altoMaximo = Math.round((maximoGrupo / topeEscala) * 140);
          return <div className="bar-group" key={dato.clave}>
            <div className="bar-stack">
              {totalGrupo > 0 && <strong className="bar-group-value" style={{ bottom: `${altoMaximo + 5}px` }}>${totalGrupo.toLocaleString('es-CL')}</strong>}
              {campos.map((campo) => {
                const valor = Number(dato[campo.id] || 0);
                const alto = Math.max(8, Math.round((valor / topeEscala) * 140));
                return (
                  <span
                    className={`bar-fill ${campo.className}`}
                    style={{ height: `${alto}px` }}
                    title={`${campo.nombre}: $${valor.toLocaleString('es-CL')}`}
                    key={campo.id}
                  />
                );
              })}
            </div>
            <small>{dato.etiqueta}</small>
          </div>
        })}
      </div>
    </div>
  );
}

function Admin({ notify = () => {} }) {
  const navigate = useNavigate();
  const { usuario } = useAuth();
  const esAdminGlobal = normalizarRol(usuario?.rol) === 'administrador';
  const idsLocalesPermitidos = esAdminGlobal ? locales.map((local) => local.id) : localesDeUsuario(usuario);
  const localesVisibles = locales.filter((local) => idsLocalesPermitidos.includes(local.id));
  const opcionesLocales = [{ id: 'general', nombre: esAdminGlobal ? 'General' : 'Mis locales' }, ...localesVisibles];
  const opcionesReporteLocales = [{ id: 'todos', nombre: esAdminGlobal ? 'Los 3 locales' : 'Mis locales' }, ...localesVisibles];
  const [tourActivo, setTourActivo] = useState(false); // tour guiado manual (botón "?" flotante)
  const [ventas, setVentas] = useState([]);
  const [cajas, setCajas] = useState([]);
  const [historialCajas, setHistorialCajas] = useState([]);
  const [usuarios, setUsuarios] = useState([]);
  const [autoconsumos, setAutoconsumos] = useState([]);
  const [firmasAutoconsumo, setFirmasAutoconsumo] = useState([]);
  const [notificacionesCierreCaja, setNotificacionesCierreCaja] = useState([]);
  const notificacionesCierreInicializadasRef = useRef(false);
  const [metodoActivo, setMetodoActivo] = useState('todos');
  const [periodo, setPeriodo] = useState('diario');
  const [ahora, setAhora] = useState(new Date());
  const [mostrarLocales, setMostrarLocales] = useState(false);
  const [reportePeriodo, setReportePeriodo] = useState('diario');
  const [reporteLocal, setReporteLocal] = useState('todos');
  const [fechaReporte, setFechaReporte] = useState('');
  const [mesReporte, setMesReporte] = useState('');
  const [anioReporte, setAnioReporte] = useState(String(new Date().getFullYear()));
  const [localActivo, setLocalActivo] = useState('general');
  const [fechaInicioGrafico, setFechaInicioGrafico] = useState('');
  const [fechaFinGrafico, setFechaFinGrafico] = useState('');
  const [trabajadorConsumo, setTrabajadorConsumo] = useState(null);

  const cambiarPeriodoReporte = (nuevoPeriodo) => {
    setReportePeriodo(nuevoPeriodo);
    setFechaReporte('');
    setMesReporte('');
    setAnioReporte(String(ahora.getFullYear()));
  };
  const restablecerFechasGrafico = () => {
    setFechaInicioGrafico('');
    setFechaFinGrafico('');
  };

  const fechaFinGraficoEfectiva = fechaFinGrafico || fechaClaveChile(ahora);
  const inicioPredeterminadoGrafico = new Date(`${fechaFinGraficoEfectiva}T12:00:00`);
  inicioPredeterminadoGrafico.setDate(inicioPredeterminadoGrafico.getDate() - 6);
  const fechaInicioGraficoEfectiva = fechaInicioGrafico || fechaClaveChile(inicioPredeterminadoGrafico);

  const buscarFirmaRegistro = (registro, firmas = firmasAutoconsumo) => firmas.find((firma) => {
    if (String(firma.trabajadorId) !== String(registro.trabajadorId) || !firma.aceptada || !firma.firmaDigital) return false;
    const diaFirma = fechaClaveChile(firma.fecha || firma.firmadaEn);
    if (diaFirma !== fechaClaveChile(registro.fecha)) return false;
    if (Array.isArray(firma.resumenConsumo?.registros)) {
      return firma.resumenConsumo.registros.some((item) => String(item.id) === String(registro.id));
    }
    return Boolean(firma.firmadaEn) && obtenerFechaVenta(registro).getTime() <= new Date(firma.firmadaEn).getTime();
  });

  useEffect(() => {
    const reloj = setInterval(() => setAhora(new Date()), 1000);
    return () => clearInterval(reloj);
  }, []);

  useEffect(() => {
    const consulta = query(collection(db, 'notificacionesAdmin'), where('tipo', 'in', ['cierre_caja_sobrante', 'cierre_caja_faltante']));
    const cancelar = onSnapshot(consulta, (snapshot) => {
      const notificaciones = snapshot.docs
        .map((documento) => ({ ...documento.data(), id: documento.id }))
        .sort((a, b) => new Date(b.creadaEn || 0).getTime() - new Date(a.creadaEn || 0).getTime());
      setNotificacionesCierreCaja(notificaciones.filter((notificacion) => !notificacion.leida));

      if (notificacionesCierreInicializadasRef.current) {
        snapshot.docChanges().filter((cambio) => cambio.type === 'added').forEach((cambio) => {
          const alerta = cambio.doc.data();
          if (!alerta.leida) notify(alerta.mensaje || alerta.titulo || 'Hay una alerta nueva de cierre de caja.', 'error');
        });
      }
      notificacionesCierreInicializadasRef.current = true;
    }, (error) => {
      console.error('No se pudieron escuchar las alertas de cierre de caja:', error);
    });
    return () => cancelar();
  }, [notify]);

  const marcarAlertaCierreRevisada = async (alerta) => {
    try {
      await updateDoc(doc(db, 'notificacionesAdmin', alerta.id), { leida: true, leidaEn: new Date().toISOString() });
    } catch (error) {
      console.error('No se pudo marcar la alerta de cierre como revisada:', error);
      notify('No se pudo actualizar la alerta de cierre.', 'error');
    }
  };

  useEffect(() => {
    let cancelarEscuchaCajas = () => {};
    let cancelarEscuchaVentas = () => {};
    let cancelarEscuchaAutoconsumos = () => {};
    let cancelarEscuchaFirmas = () => {};
    const cargarDatos = async () => {
      const ventasLocales = JSON.parse(localStorage.getItem('ventas')) || [];
      const cajasLocales = JSON.parse(localStorage.getItem('cajas')) || [];
      const autoconsumosLocales = JSON.parse(localStorage.getItem('autoconsumos')) || [];
      const firmasLocales = JSON.parse(localStorage.getItem('firmasAutoconsumo')) || [];

      setVentas(ventasLocales);
      setCajas(cajasLocales.filter(cajaEstaAbierta));
      setHistorialCajas(cajasLocales);
      setAutoconsumos(autoconsumosLocales);
      setFirmasAutoconsumo(firmasLocales);

      try {
        const usuariosLocales = JSON.parse(localStorage.getItem('usuarios')) || [];
        setUsuarios(usuariosLocales);
        const usuariosFirebase = await getDocs(collection(db, 'usuarios'));
        const usuariosRemotos = usuariosFirebase.docs.map((documento) => ({ id: documento.id, ...documento.data() }));
        const usuariosUnidos = unirPorId(usuariosLocales, usuariosRemotos);
        setUsuarios(usuariosUnidos);
        localStorage.setItem('usuarios', JSON.stringify(usuariosUnidos));
      } catch (error) {
        console.error('No se pudieron cargar usuarios de Firebase:', error);
      }

    };

    cargarDatos();
    const actualizarVentasLocales = () => {
      setVentas(JSON.parse(localStorage.getItem('ventas')) || []);
    };
    const actualizarAutoconsumosLocales = () => {
      setAutoconsumos(JSON.parse(localStorage.getItem('autoconsumos')) || []);
      setFirmasAutoconsumo(JSON.parse(localStorage.getItem('firmasAutoconsumo')) || []);
    };
    const actualizarCajasLocales = () => {
      const cajasLocales = JSON.parse(localStorage.getItem('cajas')) || [];
      setCajas(cajasLocales.filter(cajaEstaAbierta));
      setHistorialCajas((actuales) => unirCajas(actuales, cajasLocales));
    };
    window.addEventListener('ventas-actualizadas', actualizarVentasLocales);
    window.addEventListener('autoconsumos-actualizados', actualizarAutoconsumosLocales);
    window.addEventListener('cajas-actualizadas', actualizarCajasLocales);
    cancelarEscuchaVentas = onSnapshot(collection(db, 'ventas'), (snapshot) => {
      const ventasLocales = JSON.parse(localStorage.getItem('ventas')) || [];
      const ventasUnidas = unirPorId(ventasLocales, snapshot.docs.map((documento) => ({ id: documento.id, ...documento.data() })));
      setVentas(ventasUnidas);
      localStorage.setItem('ventas', JSON.stringify(ventasUnidas));
    }, (error) => console.error('No se pudieron escuchar las ventas:', error));
    cancelarEscuchaAutoconsumos = onSnapshot(collection(db, 'autoconsumos'), (snapshot) => {
      const autoconsumosLocales = JSON.parse(localStorage.getItem('autoconsumos')) || [];
      const registros = unirPorId(autoconsumosLocales, snapshot.docs.map((documento) => ({ id: documento.id, ...documento.data() })));
      setAutoconsumos(registros);
      localStorage.setItem('autoconsumos', JSON.stringify(registros));
    }, (error) => console.error('No se pudieron escuchar los autoconsumos:', error));
    cancelarEscuchaFirmas = onSnapshot(collection(db, 'firmasAutoconsumo'), (snapshot) => {
      const firmasLocales = JSON.parse(localStorage.getItem('firmasAutoconsumo')) || [];
      const firmas = unirPorId(firmasLocales, snapshot.docs.map((documento) => ({ id: documento.id, ...documento.data() })));
      setFirmasAutoconsumo(firmas);
      localStorage.setItem('firmasAutoconsumo', JSON.stringify(firmas));
    }, (error) => console.error('No se pudieron escuchar las firmas de autoconsumo:', error));
    cancelarEscuchaCajas = onSnapshot(collection(db, 'cajas'), (snapshot) => {
      const cajasLocales = JSON.parse(localStorage.getItem('cajas')) || [];
      const cajasRemotas = snapshot.docs.map((documento) => ({ id: documento.id, ...documento.data() }));
      const todasLasCajas = unirCajas(cajasLocales, cajasRemotas);
      const cajasAbiertas = todasLasCajas
        .filter(cajaEstaAbierta)
        .sort((a, b) => new Date(b.abiertaDesde || b.fecha || 0).getTime() - new Date(a.abiertaDesde || a.fecha || 0).getTime());
      setHistorialCajas(todasLasCajas);
      setCajas(cajasAbiertas);
      localStorage.setItem('cajas', JSON.stringify(cajasAbiertas));
    }, (error) => console.error('No se pudo escuchar el historial de cajas:', error));

    return () => {
      cancelarEscuchaCajas();
      cancelarEscuchaVentas();
      cancelarEscuchaAutoconsumos();
      cancelarEscuchaFirmas();
      window.removeEventListener('ventas-actualizadas', actualizarVentasLocales);
      window.removeEventListener('autoconsumos-actualizados', actualizarAutoconsumosLocales);
      window.removeEventListener('cajas-actualizadas', actualizarCajasLocales);
    };
  }, []);

  const cerrarCajaAdmin = async (caja) => {
    const cerradaEn = new Date().toISOString();
    const cajasActualizadas = cajas.filter((item) => item.id !== caja.id);

    setCajas(cajasActualizadas);
    setHistorialCajas((actuales) => actuales.map((item) => item.id === caja.id ? { ...item, estado: 'cerrada', cerradaEn, cerradaPor: 'administrador' } : item));
    localStorage.setItem('cajas', JSON.stringify(cajasActualizadas));
    window.dispatchEvent(new Event('cajas-actualizadas'));

    try {
      await updateDoc(doc(db, 'cajas', caja.id), {
        estado: 'cerrada',
        cerradaEn,
        cerradaPor: 'administrador',
      });
    } catch (error) {
      console.error('No se pudo cerrar la caja en Firebase:', error);
    }
  };

  const ventasNormalizadas = ventas.map((venta) => ({
    ...venta,
    localNormalizado: normalizarLocal(venta),
    metodoPagoNormalizado: normalizarMetodoPago(venta),
    total: obtenerMonto(venta),
  })).filter((venta) => esAdminGlobal || idsLocalesPermitidos.includes(venta.localNormalizado));
  const ventasRangoGrafico = ventasNormalizadas.filter((venta) => {
    const fecha = fechaClaveChile(venta.fecha || venta.createdAt || venta.date || venta.dia);
    return fecha >= fechaInicioGraficoEfectiva && fecha <= fechaFinGraficoEfectiva;
  });
  const ventasFiltradas =
    localActivo === 'general'
      ? ventasRangoGrafico
      : ventasRangoGrafico.filter((venta) => venta.localNormalizado === localActivo);
  const datosGeneral = prepararSeries(ventasRangoGrafico, periodo, fechaInicioGraficoEfectiva, fechaFinGraficoEfectiva);
  const datosLocal = prepararSeries(ventasFiltradas, periodo, fechaInicioGraficoEfectiva, fechaFinGraficoEfectiva);
  const datosMetodosPago = prepararSeriesMetodosPago(ventasFiltradas, periodo, fechaInicioGraficoEfectiva, fechaFinGraficoEfectiva);
  const nombreLocalActivo = opcionesLocales.find((local) => local.id === localActivo)?.nombre || 'General';
  const datosVentasActivas = localActivo === 'general' ? datosGeneral : datosLocal;
  const camposVentasActivas =
    localActivo === 'general'
      ? localesVisibles.map((local) => ({
          id: local.id,
          nombre: local.nombre,
          className: local.id === 'comidaRapida' ? 'bar-comida_rapida' : `bar-${local.id}`,
        }))
      : [
          {
            id: localActivo,
            nombre: nombreLocalActivo,
            className: localActivo === 'comidaRapida' ? 'bar-comida_rapida' : `bar-${localActivo}`,
          },
        ];
  const camposMetodosActivos =
    metodoActivo === 'todos'
      ? metodosPago.map((metodo) => ({
          id: metodo.id,
          nombre: metodo.nombre,
          className: `bar-pay-${metodo.id}`,
        }))
      : [
          {
            id: metodoActivo,
            nombre: metodosPago.find((metodo) => metodo.id === metodoActivo)?.nombre || 'Método',
            className: `bar-pay-${metodoActivo}`,
          },
        ];
  const totalGeneral = ventasNormalizadas.reduce((a, b) => a + b.total, 0);
  const totalFiltrado = ventasFiltradas.reduce((a, b) => a + b.total, 0);
  const hoy = fechaClaveChile(new Date());
  const filtrosPeriodoReporte = { periodo: reportePeriodo, fecha: fechaReporte, mes: mesReporte, anio: anioReporte };
  const ventasHoy = ventasNormalizadas.filter((venta) => fechaClaveChile(venta.fecha || venta.createdAt || venta.date || venta.dia) === hoy);
  const totalHoy = ventasHoy.reduce((suma, venta) => suma + venta.total, 0);
  const autoconsumosVisibles = autoconsumos.filter((registro) => esAdminGlobal || idsLocalesPermitidos.includes(normalizarLocal(registro)));
  const autoconsumosHoy = autoconsumosVisibles.filter((registro) => fechaClaveChile(registro.fecha || registro.createdAt || registro.date || registro.dia) === hoy);
  const totalAutoconsumosHoy = autoconsumosHoy.reduce((suma, registro) => suma + Number(registro.total || 0), 0);
  const idsTrabajadoresVisibles = new Set(autoconsumosVisibles.map((registro) => String(registro.trabajadorId)));
  const firmasHoy = firmasAutoconsumo.filter((firma) => (esAdminGlobal || idsTrabajadoresVisibles.has(String(firma.trabajadorId))) && fechaClaveChile(firma.fecha || firma.firmadaEn) === hoy && firma.aceptada && firma.firmaDigital);
  const autoconsumosPorLocalHoy = localesVisibles.map((local) => ({
    ...local,
    cantidad: autoconsumosHoy.filter((registro) => normalizarLocal(registro) === local.id).length,
    total: autoconsumosHoy.filter((registro) => normalizarLocal(registro) === local.id).reduce((suma, registro) => suma + Number(registro.total || 0), 0),
  }));
  const autoconsumosReporte = autoconsumosVisibles
    .filter((registro) => reporteLocal === 'todos' || normalizarLocal(registro) === reporteLocal)
    .filter((registro) => coincidePeriodoReporte(registro.fecha || registro.createdAt || registro.date || registro.dia, filtrosPeriodoReporte));
  const serieAutoconsumosDiarios = prepararSerieAutoconsumosDiarios(autoconsumosVisibles, fechaInicioGraficoEfectiva, fechaFinGraficoEfectiva);
  const ventasPorLocalHoy = localesVisibles.map((local) => {
    const ventasLocal = ventasHoy.filter((venta) => venta.localNormalizado === local.id);
    return {
      ...local,
      cantidad: ventasLocal.length,
      total: ventasLocal.reduce((suma, venta) => suma + venta.total, 0),
    };
  });
  const historialCajasVisible = historialCajas.filter((caja) => esAdminGlobal || idsLocalesPermitidos.includes(normalizarLocal(caja)));
  const cajasVisibles = cajas.filter((caja) => esAdminGlobal || idsLocalesPermitidos.includes(normalizarLocal(caja)));
  const resumenCajasHoy = cajasVisibles.map((caja) => {
    const ventasCaja = ventasHoy.filter((venta) => venta.cajaId === caja.id);
    const totalVentas = ventasCaja.reduce((suma, venta) => suma + venta.total, 0);
    const ventasEfectivo = ventasCaja
      .filter((venta) => venta.metodoPagoNormalizado === 'efectivo')
      .reduce((suma, venta) => suma + venta.total, 0);
    const fondoInicial = Number(caja.efectivoInicial || 0);

    return {
      id: caja.id,
      totalVentas,
      ventasEfectivo,
      fondoInicial,
      efectivoEnCaja: fondoInicial + ventasEfectivo,
    };
  });
  const resumenCajasReporte = historialCajasVisible
    .filter((caja) => reporteLocal === 'todos' || normalizarLocal(caja) === reporteLocal)
    .filter((caja) => coincidePeriodoReporte(caja.abiertaDesde || caja.fecha || caja.cerradaEn, filtrosPeriodoReporte))
    .map((caja) => {
      const ventasDeCaja = ventasNormalizadas.filter((venta) => venta.cajaId === caja.id);
      const ventasEfectivo = ventasDeCaja.filter((venta) => venta.metodoPagoNormalizado === 'efectivo').reduce((suma, venta) => suma + venta.total, 0);
      const fondoInicial = Number(caja.efectivoInicial || 0);
      return { ...caja, totalVentas: ventasDeCaja.reduce((suma, venta) => suma + venta.total, 0), fondoInicial, efectivoEnCaja: fondoInicial + ventasEfectivo };
    });
  const totalMetodos = metodosPago.map((metodo) => ({
    ...metodo,
    total: ventasFiltradas
      .filter((venta) => venta.metodoPagoNormalizado === metodo.id)
      .reduce((suma, venta) => suma + venta.total, 0),
  }));
  const nombreMetodoActivo =
    metodoActivo === 'todos'
      ? 'Todos los métodos'
      : metodosPago.find((metodo) => metodo.id === metodoActivo)?.nombre || 'Método';
  const aniosReporte = [...new Set([
    new Date().getFullYear(),
    ...ventasNormalizadas.map((venta) => obtenerFechaVenta(venta).getFullYear()),
    ...autoconsumosVisibles.map((registro) => Number(fechaClaveChile(registro.fecha || registro.createdAt || registro.date || registro.dia).slice(0, 4))).filter(Boolean),
    ...historialCajasVisible.map((caja) => Number(fechaClaveChile(caja.abiertaDesde || caja.fecha || caja.cerradaEn).slice(0, 4))).filter(Boolean),
  ])].sort((a, b) => b - a);

  const filtrarVentasReporte = () => {
    return ventasNormalizadas
      .filter((venta) => reporteLocal === 'todos' || venta.localNormalizado === reporteLocal)
      .filter((venta) => {
        const fechaVenta = obtenerFechaVenta(venta);
        const mesVenta = `${fechaVenta.getFullYear()}-${String(fechaVenta.getMonth() + 1).padStart(2, '0')}`;
        const fechaVentaTexto = `${mesVenta}-${String(fechaVenta.getDate()).padStart(2, '0')}`;

        if (reportePeriodo === 'mensual') return !mesReporte || mesVenta === mesReporte;
        if (reportePeriodo === 'anual') return !anioReporte || fechaVenta.getFullYear() === Number(anioReporte);
        if (reportePeriodo === 'semanal') {
          if (!fechaReporte) return true;
          return fechaClaveChile(obtenerInicioSemana(new Date(`${fechaClaveChile(fechaVenta)}T12:00:00`)))
            === fechaClaveChile(obtenerInicioSemana(new Date(`${fechaReporte}T12:00:00`)));
        }

        return !fechaReporte || fechaVentaTexto === fechaReporte;
      });
  };

  const descripcionFiltroReporte = () => {
    if (reportePeriodo === 'mensual' && mesReporte) {
      return new Date(`${mesReporte}-01T00:00:00`).toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
    }
    if (reportePeriodo === 'anual' && anioReporte) return anioReporte;
    if ((reportePeriodo === 'diario' || reportePeriodo === 'semanal') && fechaReporte) {
      return new Date(`${fechaReporte}T00:00:00`).toLocaleDateString('es-CL', { day: '2-digit', month: 'long', year: 'numeric' });
    }
    return 'Todas las fechas';
  };

  const controlesReporteCompartidos = () => (
    <div className="report-options report-options-extra">
      <div className="report-field">
        <h4>Período</h4>
        <div className="period-toggle">
          {[['diario', 'Diario'], ['semanal', 'Semanal'], ['mensual', 'Mensual'], ['anual', 'Anual']].map(([id, label]) => (
            <button type="button" className={reportePeriodo === id ? 'active' : ''} onClick={() => cambiarPeriodoReporte(id)} key={id}>{label}</button>
          ))}
        </div>
        <h4 className="report-date-heading">Seleccionar fecha</h4>
        <p className="muted">{reportePeriodo === 'diario' ? 'Selecciona el día del que deseas descargar el reporte.' : reportePeriodo === 'semanal' ? 'Selecciona un día de la semana que deseas consultar.' : reportePeriodo === 'mensual' ? 'Selecciona el mes que deseas consultar.' : 'Selecciona el año que deseas consultar.'}</p>
        <div className="report-date-control">
          {reportePeriodo === 'mensual' ? <input type="month" value={mesReporte} onChange={(evento) => setMesReporte(evento.target.value)} className="field" />
            : reportePeriodo === 'anual' ? <select value={anioReporte} onChange={(evento) => setAnioReporte(evento.target.value)} className="field">{aniosReporte.map((anio) => <option value={anio} key={anio}>{anio}</option>)}</select>
              : <input type="date" value={fechaReporte} onChange={(evento) => setFechaReporte(evento.target.value)} className="field" />}
          <button type="button" className="btn btn-secondary" onClick={() => {
            setFechaReporte('');
            setMesReporte('');
            setAnioReporte(String(ahora.getFullYear()));
          }}>Restablecer fecha</button>
        </div>
        <p className="report-selected-period">Reporte seleccionado: {descripcionFiltroReporte()}</p>
      </div>
      <div className="report-field">
        <h4>Local</h4>
        <div className="local-selector in-chart">
          {opcionesReporteLocales.map((local) => <button type="button" className={reporteLocal === local.id ? 'active' : ''} onClick={() => setReporteLocal(local.id)} key={local.id}>{local.nombre}</button>)}
        </div>
      </div>
    </div>
  );

  const generarPDF = () => {
    const ventasReporte = filtrarVentasReporte();
    const total = ventasReporte.reduce((suma, venta) => suma + venta.total, 0);
    const usuariosPorCorreo = new Map(usuarios.map((usuario) => [String(usuario.email || (String(usuario.user || '').includes('@') ? usuario.user : '')).toLowerCase(), usuario]));
    const doc = new jsPDF({ orientation: 'landscape' });
    const anchoPagina = doc.internal.pageSize.getWidth();
    const margen = 14;
    const anchoTabla = anchoPagina - margen * 2;
    const subtitulo = `${nombreLocalReporte(reporteLocal, esAdminGlobal ? 'Los 3 locales' : 'Mis locales')} - ${nombrePeriodoReporte(reportePeriodo)}: ${descripcionFiltroReporte()}`;

    const dibujarEncabezado = () => {
      doc.setFillColor(15, 118, 110);
      doc.rect(0, 0, anchoPagina, 28, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(18);
      doc.text('REPORTE DE VENTAS', margen, 12);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.text(subtitulo, margen, 21);

      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text(`Total vendido: $${total.toLocaleString('es-CL')}`, margen, 39);
      doc.text(`Ventas: ${ventasReporte.length}`, margen + 82, 39);
      doc.text(`Generado: ${formatearFechaHora(new Date())}`, margen + 130, 39);

      doc.setFillColor(241, 245, 249);
      doc.rect(margen, 48, anchoTabla, 9, 'F');
      doc.setFontSize(9);
      doc.setFont('helvetica', 'bold');
      doc.text('Nombre', margen + 3, 54);
      doc.text('Local', margen + 70, 54);
      doc.text('Método', margen + 122, 54);
      doc.text('Fecha', margen + 174, 54);
      doc.text('Total', margen + 238, 54);
    };

    dibujarEncabezado();

    if (ventasReporte.length === 0) {
      doc.setTextColor(100, 116, 139);
      doc.setFont('helvetica', 'normal');
      doc.text('No hay ventas registradas para los filtros seleccionados.', margen, 70);
      doc.save(`reporte-ventas-${reportePeriodo}.pdf`);
      return;
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    let y = 66;

    ventasReporte.forEach((venta) => {
      if (y > 188) {
        doc.addPage();
        dibujarEncabezado();
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        y = 66;
      }

      doc.setDrawColor(226, 232, 240);
      doc.line(margen, y + 3, anchoPagina - margen, y + 3);
      doc.setTextColor(15, 23, 42);
      doc.text(limpiarTextoPDF(obtenerNombreUsuarioVenta(venta, usuariosPorCorreo), 32), margen + 3, y);
      doc.text(limpiarTextoPDF(venta.localNombre || venta.local || venta.modulo, 22), margen + 70, y);
      doc.text(limpiarTextoPDF(venta.metodoPago, 18), margen + 122, y);
      doc.text(formatearFechaHora(obtenerFechaVenta(venta)), margen + 174, y);
      doc.text(`$${venta.total.toLocaleString('es-CL')}`, margen + 238, y);
      y += 10;
    });

    doc.save(`reporte-ventas-${reportePeriodo}.pdf`);
  };

  const generarPDFAutoconsumo = (registros, trabajador = 'general', periodo = 'Todas las fechas') => {
    const doc = new jsPDF();
    const ancho = doc.internal.pageSize.getWidth();
    const alto = doc.internal.pageSize.getHeight();
    const margen = 14;
    let y = 40;
    const dibujarCabecera = () => {
      doc.setFillColor(91, 33, 182);
      doc.rect(0, 0, ancho, 27, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.text('RESUMEN DE AUTOCONSUMO', margen, 12);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.text(`Período: ${periodo} · Trabajador: ${trabajador}`, margen, 20);
      doc.setTextColor(15, 23, 42);
      y = 36;
    };
    dibujarCabecera();
    if (!registros.length) {
      doc.setFontSize(10);
      doc.text('No hay autoconsumos registrados para este resumen.', margen, y);
    }
    registros.forEach((registro) => {
      const productos = (registro.productos || []).map((producto) => `${producto.cantidad}× ${producto.nombre}`).join(', ') || 'Sin detalle de productos';
      const lineas = doc.splitTextToSize(productos, ancho - margen * 2 - 4);
      const altura = 24 + Math.max(1, lineas.length) * 5;
      if (y + altura > alto - 18) { doc.addPage(); dibujarCabecera(); }
      const firma = buscarFirmaRegistro(registro);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(margen, y, ancho - margen * 2, altura, 2, 2);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text(limpiarTextoPDF(registro.trabajadorNombre || trabajador, 55), margen + 4, y + 7);
      doc.text(`$${Number(registro.total || 0).toLocaleString('es-CL')}`, ancho - margen - 4, y + 7, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.text(`${registro.localNombre || registro.local || 'Local'} · ${formatearFechaHora(obtenerFechaVenta(registro))} · ${firma ? 'Firmado' : 'No firmado'}`, margen + 4, y + 13);
      doc.text(lineas, margen + 4, y + 19);
      y += altura + 4;
    });
    const total = registros.reduce((suma, registro) => suma + Number(registro.total || 0), 0);
    if (y + 12 > alto - 12) { doc.addPage(); dibujarCabecera(); }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(`Total: $${total.toLocaleString('es-CL')} · ${registros.length} registro(s)`, margen, y + 5);
    const nombrePeriodo = String(periodo).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || hoy;
    doc.save(`autoconsumo-${trabajador === 'general' ? 'general' : 'trabajador'}-${nombrePeriodo}.pdf`);
  };

  const generarPDFCajas = () => {
    const documento = new jsPDF({ orientation: 'landscape' });
    const ancho = documento.internal.pageSize.getWidth();
    const margen = 12;
    const totalVentasReporte = resumenCajasReporte.reduce((suma, caja) => suma + caja.totalVentas, 0);
    const cabecera = () => {
      documento.setFillColor(15, 118, 110);
      documento.rect(0, 0, ancho, 27, 'F');
      documento.setTextColor(255, 255, 255);
      documento.setFont('helvetica', 'bold');
      documento.setFontSize(16);
      documento.text('REPORTE DE CONTROL DE CAJAS', margen, 12);
      documento.setFont('helvetica', 'normal');
      documento.setFontSize(9);
      documento.text(`${nombreLocalReporte(reporteLocal, esAdminGlobal ? 'Los 3 locales' : 'Mis locales')} · ${nombrePeriodoReporte(reportePeriodo)}: ${descripcionFiltroReporte()}`, margen, 20);
      documento.setTextColor(15, 23, 42);
      documento.setFont('helvetica', 'bold');
      documento.text(`Cajas: ${resumenCajasReporte.length} · Ventas asociadas: $${totalVentasReporte.toLocaleString('es-CL')}`, margen, 36);
      documento.setFillColor(241, 245, 249);
      documento.rect(margen, 42, ancho - margen * 2, 10, 'F');
      documento.setFontSize(8);
      documento.text('Local', margen + 2, 49);
      documento.text('Responsable', margen + 35, 49);
      documento.text('Estado', margen + 82, 49);
      documento.text('Apertura', margen + 112, 49);
      documento.text('Cierre', margen + 157, 49);
      documento.text('Fondo inicial', margen + 200, 49);
      documento.text('Ventas', margen + 235, 49);
      documento.text('Efectivo final', margen + 260, 49);
    };
    cabecera();
    if (resumenCajasReporte.length === 0) {
      documento.setFont('helvetica', 'normal');
      documento.setTextColor(100, 116, 139);
      documento.text('No hay cajas registradas para el período y local seleccionados.', margen, 64);
    } else {
      let y = 61;
      resumenCajasReporte.forEach((caja) => {
        if (y > 190) { documento.addPage(); cabecera(); y = 61; }
        documento.setDrawColor(226, 232, 240);
        documento.line(margen, y + 3, ancho - margen, y + 3);
        documento.setTextColor(15, 23, 42);
        documento.setFont('helvetica', 'normal');
        documento.setFontSize(7.5);
        documento.text(limpiarTextoPDF(caja.localNombre || caja.local, 17), margen + 2, y);
        documento.text(limpiarTextoPDF([caja.nombre, caja.apellido].filter(Boolean).join(' ') || caja.usuario, 25), margen + 35, y);
        documento.text(caja.estado || 'abierta', margen + 82, y);
        documento.text(caja.abiertaDesde ? formatearFechaHora(caja.abiertaDesde) : '-', margen + 112, y);
        documento.text(caja.cerradaEn ? formatearFechaHora(caja.cerradaEn) : 'Abierta', margen + 157, y);
        documento.text(`$${caja.fondoInicial.toLocaleString('es-CL')}`, margen + 200, y);
        documento.text(`$${caja.totalVentas.toLocaleString('es-CL')}`, margen + 235, y);
        documento.text(`$${caja.efectivoEnCaja.toLocaleString('es-CL')}`, margen + 260, y);
        y += 9;
      });
    }
    const periodoArchivo = String(descripcionFiltroReporte()).toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'general';
    documento.save(`control-cajas-${periodoArchivo}.pdf`);
  };

  return (
    <main className="dashboard-page">
      <Joyride
        run={tourActivo}
        continuous
        onEvent={(datos) => {
          // La X de Joyride avanza al paso siguiente si no se maneja: aquí cierra el tour.
          const cerroConX = datos.type === EVENTS.STEP_AFTER && datos.action === ACTIONS.CLOSE;
          if (datos.type === EVENTS.TOUR_END || cerroConX) setTourActivo(false);
        }}
        options={{
          skipBeacon: true,
          showProgress: true,
          buttons: ['back', 'close', 'skip', 'primary'],
        }}
        locale={{
          back: 'Anterior',
          close: 'Cerrar',
          last: 'Finalizar',
          next: 'Siguiente',
          nextWithProgress: 'Siguiente ({current} de {total})',
          skip: 'Saltar',
        }}
        steps={[
          {
            target: '[data-tour="admin-locales"]',
            content: 'Desde "Locales" entras directo al punto de venta de Almacén, Cafetería y Comida Rápida, o a los pedidos de Delivery.',
          },
          {
            target: '[data-tour="admin-stats"]',
            content: 'Resumen rápido del negocio: ventas totales, ventas de hoy y cantidad de cajas abiertas.',
          },
          {
            target: '[data-tour="admin-autoconsumo"]',
            content: 'Control del autoconsumo del día: cuántos registros hay y su monto, identificados por trabajador, credencial y firma digital. Con el ícono ◉ de cada fila abres el resumen de esa persona y puedes descargarlo en PDF.',
          },
          {
            target: '[data-tour="admin-cajas"]',
            content: 'Aquí ves las cajas abiertas y las ventas acumuladas de hoy por local. Si una caja quedó abierta, puedes cerrarla desde esta sección.',
          },
          {
            target: '[data-tour="admin-graficos"]',
            content: 'Gráficos de ventas por local. Cambia entre vista diaria, semanal o mensual y filtra por método de pago.',
          },
          {
            target: '[data-tour="admin-reporte"]',
            content: 'Descarga un reporte en PDF eligiendo el período (diario, semanal, mensual o anual) y el local.',
          },
        ]}
      />
      <header className="dashboard-topbar">
        <div>
          <p className="eyebrow">administrador</p>
          <h1>Panel de control</h1>
          <p className="datetime-line">{formatearFechaHora(ahora)}</p>
        </div>
        <div className="admin-actions">
          <button
            data-tour="admin-locales"
            className="btn btn-primary"
            onClick={() => {
              setMostrarLocales(!mostrarLocales);
            }}
          >
            Locales
          </button>
          <button className="btn btn-secondary" onClick={() => navigate('portal')}>
            Volver al portal
          </button>
        </div>
      </header>

      {mostrarLocales && (
        <section className="admin-local-panel portal-shell">
          <div className="portal-header">
            <div>
              <p className="eyebrow">Módulos de caja</p>
              <h2>Selecciona un local</h2>
              <p className="muted">Accede directamente al punto de venta de cualquier local.</p>
            </div>
            <button className="btn btn-secondary" onClick={() => setMostrarLocales(false)}>
              Volver al panel
            </button>
          </div>

          <div className="action-grid">
            {localesVisibles.some((local) => local.id === 'almacen') && <button className="module-card local-card-almacen" onClick={() => navigate('/almacen', { state: { volverA: '/admin' } })}>
              <span className="module-icon">Almacén</span>
              <strong>Punto de venta</strong>
              <small>Ingresar al punto de venta del almacén.</small>
            </button>}

            {localesVisibles.some((local) => local.id === 'cafeteria') && <button className="module-card local-card-cafeteria" onClick={() => navigate('/cafeteria', { state: { volverA: '/admin' } })}>
              <span className="module-icon">Cafetería</span>
              <strong>Punto de venta</strong>
              <small>Ingresar al punto de venta de cafetería.</small>
            </button>}

            {localesVisibles.some((local) => local.id === 'comidaRapida') && <button className="module-card local-card-comida-rapida" onClick={() => navigate('/comidaRapida', { state: { volverA: '/admin' } })}>
              <span className="module-icon">Comida</span>
              <strong>Punto de venta</strong>
              <small>Ingresar al punto de venta de comida rápida.</small>
            </button>}

            <button className="module-card local-card-delivery" onClick={() => navigate('/delivery')}>
              <span className="module-icon">Delivery</span>
              <strong>Pedidos online</strong>
              <small>Ver los pedidos disponibles para reparto.</small>
            </button>
          </div>
        </section>
      )}

      <section data-tour="admin-stats" className="stats-grid admin-stats-grid">
        <div className="stat-card">
          <span>Ventas totales</span>
          <strong>${totalGeneral.toLocaleString('es-CL')}</strong>
          <small>{ventasNormalizadas.length} ventas registradas</small>
        </div>

        <div className="stat-card">
          <span>Ventas de hoy</span>
          <strong>${totalHoy.toLocaleString('es-CL')}</strong>
          <small>{ventasHoy.length} ventas realizadas hoy</small>
        </div>

        <div className="stat-card">
          <span>Cajas abiertas</span>
          <strong>{cajasVisibles.length}</strong>
          <small>Movimientos disponibles</small>
        </div>
      </section>

      <section data-tour="admin-autoconsumo" className="analytics-panel autoconsumo-dashboard">
        <div className="analytics-head"><div><p className="eyebrow">Autoconsumo personal</p><h2>Control y trazabilidad del día</h2><p className="muted">Registros identificados por trabajador, credencial y firma digital.</p></div></div>
        <div className="autoconsumo-kpis">
          <div><span>Autoconsumos hoy</span><strong>{autoconsumosHoy.length}</strong></div>
          <div><span>Monto referencial</span><strong>${totalAutoconsumosHoy.toLocaleString('es-CL')}</strong></div>
          <div><span>Firmas diarias</span><strong>{firmasHoy.length}</strong></div>
        </div>
        <div className="daily-local-summary">
          {autoconsumosPorLocalHoy.map((local) => <div className="daily-local-row" key={local.id}><span>{local.nombre}</span><small>{local.cantidad} registros</small><strong>${local.total.toLocaleString('es-CL')}</strong></div>)}
        </div>
        <div className="autoconsumo-chart">
        <div className="chart-title"><h3>Gráfico de consumo diario</h3><span>{fechaInicioGrafico || fechaFinGrafico ? 'Rango seleccionado' : 'Últimos 7 días, incluido hoy'}</span></div>
          <div className="report-date-control chart-date-filter">
            <label>Desde <input type="date" value={fechaInicioGraficoEfectiva} max={fechaFinGraficoEfectiva || undefined} onChange={(evento) => setFechaInicioGrafico(evento.target.value)} className="field" /></label>
            <label>Hasta <input type="date" value={fechaFinGraficoEfectiva} min={fechaInicioGraficoEfectiva || undefined} onChange={(evento) => setFechaFinGrafico(evento.target.value)} className="field" /></label>
            <button type="button" className="btn btn-secondary" onClick={restablecerFechasGrafico}>Restablecer fechas</button>
          </div>
          <Barras datos={serieAutoconsumosDiarios} campos={[{ id: 'total', nombre: 'Autoconsumo', className: 'bar-autoconsumo' }]} />
        </div>
        <div className="autoconsumo-list">
          {autoconsumosHoy.length === 0 ? <p className="muted">Aún no hay autoconsumos registrados hoy.</p> : autoconsumosHoy.slice().reverse().map((registro) => {
            const firma = buscarFirmaRegistro(registro, firmasHoy);
            const tieneFirma = Boolean(firma);
            return <article key={registro.id} className="autoconsumo-row"><div><strong>{registro.trabajadorNombre || 'Trabajador/a'}</strong><span>{registro.localNombre || registro.local} · Credencial {registro.credencial || 'virtual'}</span><small>{(registro.productos || []).map((producto) => `${producto.cantidad}× ${producto.nombre}`).join(', ') || 'Sin detalle'} · {formatearFechaHora(obtenerFechaVenta(registro))}</small></div><div className="autoconsumo-row-actions"><strong>${Number(registro.total || 0).toLocaleString('es-CL')}</strong><small className={tieneFirma ? 'signature-ok' : 'signature-pending'}>{tieneFirma ? 'Firmado' : 'No firmado'}</small><button type="button" className="btn btn-secondary btn-small autoconsumo-eye" aria-label={`Ver resumen de ${registro.trabajadorNombre || 'trabajador'}`} title="Ver resumen de consumo" onClick={() => setTrabajadorConsumo({ registro, firma })}>◉</button></div></article>;
          })}
        </div>
        <section className="report-panel autoconsumo-report-panel">
          <div className="analytics-head"><div><p className="eyebrow">Reportes</p><h2>Descargar reporte de Autoconsumo en PDF</h2></div></div>
          {controlesReporteCompartidos()}
        </section>
        <button type="button" className="btn btn-primary report-download autoconsumo-pdf-download" onClick={() => generarPDFAutoconsumo(autoconsumosReporte, 'general', descripcionFiltroReporte())}>
          Descargar autoconsumos PDF
        </button>
      </section>

      {trabajadorConsumo && (() => {
        const { registro, firma } = trabajadorConsumo;
        const delTrabajador = autoconsumosHoy.filter((item) => String(item.trabajadorId) === String(registro.trabajadorId));
        const resumenGuardado = firma?.resumenConsumo;
        const detalle = resumenGuardado?.registros || delTrabajador;
        const total = Number(resumenGuardado?.total ?? delTrabajador.reduce((suma, item) => suma + Number(item.total || 0), 0));
        return <div className="consumo-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setTrabajadorConsumo(null); }}>
          <section className="consumo-modal" role="dialog" aria-modal="true" aria-labelledby="consumo-modal-title">
            <div className="modal-head"><div><p className="eyebrow">Resumen de autoconsumo</p><h2 id="consumo-modal-title">{registro.trabajadorNombre || 'Trabajador/a'}</h2></div><button type="button" className="icon-btn" aria-label="Cerrar" onClick={() => setTrabajadorConsumo(null)}>×</button></div>
            <p className={firma ? 'signature-ok' : 'signature-pending'}>{firma ? `Firmado${firma.firmadaEn ? ` · ${formatearFechaHora(new Date(firma.firmadaEn))}` : ''}` : 'No firmado'}</p>
            <div className="consumo-modal-summary"><span>{detalle.length} registro(s)</span><strong>Total: ${total.toLocaleString('es-CL')}</strong></div>
            <div className="consumo-modal-list">{detalle.map((item, index) => <article key={item.id || index}><div><strong>{item.localNombre || item.local || 'Local'}</strong><small>{(item.productos || []).map((producto) => `${producto.cantidad}× ${producto.nombre}`).join(', ') || 'Sin productos'}{item.fecha ? ` · ${formatearFechaHora(obtenerFechaVenta(item))}` : ''}</small></div><b>${Number(item.total || 0).toLocaleString('es-CL')}</b></article>)}</div>
            {firma?.firmaDigital && <img className="consumo-signature-image" src={firma.firmaDigital} alt="Firma digital del trabajador" />}
            <div className="modal-actions"><button type="button" className="btn btn-secondary" onClick={() => generarPDFAutoconsumo(detalle, registro.trabajadorNombre || 'trabajador')}>Descargar resumen PDF</button><button type="button" className="btn btn-primary" onClick={() => setTrabajadorConsumo(null)}>Cerrar</button></div>
          </section>
        </div>;
      })()}

      <section className="open-cash-panel cash-close-alert-panel">
        <div className="analytics-head">
          <div>
            <p className="eyebrow">Alertas</p>
            <h2>Alertas de cierre de caja</h2>
            <p className="muted">Aquí aparecen los sobrantes y faltantes informados al cerrar cada turno.</p>
          </div>
          {notificacionesCierreCaja.length > 0 && <strong>{notificacionesCierreCaja.length} pendiente(s)</strong>}
        </div>
        {notificacionesCierreCaja.length === 0 ? <p className="muted">No hay alertas de cuadre pendientes.</p> : (
          <div className="open-cash-list">
            {notificacionesCierreCaja.map((alerta) => (
              <article className="cash-close-alert-row" key={alerta.id}>
                <div>
                  <strong>{alerta.titulo || 'Diferencia en cierre de caja'}</strong>
                  <span>{alerta.localNombre || alerta.local} · {alerta.cajeroNombre || alerta.cajero}</span>
                  <small>{alerta.mensaje}</small>
                  <small>Efectivo esperado: ${Number(alerta.efectivoEsperado || 0).toLocaleString('es-CL')} · contado: ${Number(alerta.efectivoContado || 0).toLocaleString('es-CL')}</small>
                  <small>Diferencia: ${Math.abs(Number(alerta.diferenciaCaja || 0)).toLocaleString('es-CL')} · {formatearFechaHora(alerta.creadaEn)}</small>
                </div>
                <button type="button" className="btn btn-secondary btn-small" onClick={() => marcarAlertaCierreRevisada(alerta)}>Marcar revisada</button>
              </article>
            ))}
          </div>
        )}
      </section>

      <section data-tour="admin-cajas" className="open-cash-panel">
        <div className="analytics-head">
          <div>
            <p className="eyebrow">Control de cajas</p>
            <h2>Cajas abiertas</h2>
            <p className="muted">Puedes cerrar una caja desde aquí si quedó abierta.</p>
          </div>
        </div>

        <div className="open-cash-list">
          {cajasVisibles.length === 0 ? (
            <p className="muted">No hay cajas abiertas.</p>
          ) : (
            cajasVisibles.map((caja) => {
              const resumen = resumenCajasHoy.find((item) => item.id === caja.id);
              return (
                <div className="open-cash-row" key={claveCaja(caja)}>
                  <div>
                    <strong>{caja.localNombre || caja.local}</strong>
                    <span>{caja.nombre ? `${caja.nombre} ${caja.apellido}` : caja.usuario}</span>
                    <small>Abierta: {formatearFechaHora(caja.abiertaDesde)}</small>
                    <div className="cash-day-summary">
                      <small>Fondo inicial: ${resumen?.fondoInicial.toLocaleString('es-CL') || '0'}</small>
                      <small>Ventas de hoy: ${resumen?.totalVentas.toLocaleString('es-CL') || '0'}</small>
                      <strong>Efectivo en caja: ${resumen?.efectivoEnCaja.toLocaleString('es-CL') || '0'}</strong>
                    </div>
                  </div>
                  <button className="btn btn-danger" onClick={() => cerrarCajaAdmin(caja)}>
                    Cerrar caja
                  </button>
                </div>
              );
            })
          )}
        </div>

        <section className="report-panel cash-history-report">
          <div className="analytics-head">
            <div><p className="eyebrow">Reportes</p><h2>Descargar reporte del Control de caja en PDF</h2></div>
          </div>
          {controlesReporteCompartidos()}
          <button type="button" className="btn btn-primary report-download" onClick={generarPDFCajas}>Descargar reporte PDF</button>
        </section>

      </section>

      <section data-tour="admin-graficos" className="analytics-panel">
        <div className="analytics-head">
          <div>
            <p className="eyebrow">Gráficos de ventas</p>
            <h2>Resumen por local</h2>
            <p className="muted">Compara ventas por local y método de pago. Elige un período y un rango de fechas.</p>
          </div>
          <div className="period-toggle">
            <button className={periodo === 'diario' ? 'active' : ''} onClick={() => setPeriodo('diario')}>
              Día
            </button>
            <button className={periodo === 'semanal' ? 'active' : ''} onClick={() => setPeriodo('semanal')}>
              Semanal
            </button>
            <button className={periodo === 'mensual' ? 'active' : ''} onClick={() => setPeriodo('mensual')}>
              Mensual
            </button>
          </div>
        </div>

        <div className="chart-grid">
          <article className="chart-card">
            <div className="chart-title">
              <h3>{localActivo === 'general' ? (esAdminGlobal ? 'General de los 3 locales' : 'Resumen de mis locales') : nombreLocalActivo}</h3>
              <span>${totalFiltrado.toLocaleString('es-CL')}</span>
            </div>
            <div className="local-selector in-chart">
              {opcionesLocales.map((local) => (
                <button
                  className={localActivo === local.id ? 'active' : ''}
                  onClick={() => setLocalActivo(local.id)}
                  key={local.id}
                >
                  {local.nombre}
                </button>
              ))}
            </div>
            <div className="report-date-control chart-date-filter">
              <label>Desde <input type="date" value={fechaInicioGraficoEfectiva} max={fechaFinGraficoEfectiva || undefined} onChange={(evento) => setFechaInicioGrafico(evento.target.value)} className="field" /></label>
              <label>Hasta <input type="date" value={fechaFinGraficoEfectiva} min={fechaInicioGraficoEfectiva || undefined} onChange={(evento) => setFechaFinGrafico(evento.target.value)} className="field" /></label>
              <button type="button" className="btn btn-secondary" onClick={restablecerFechasGrafico}>Restablecer fechas</button>
            </div>
            <Barras datos={datosVentasActivas} campos={camposVentasActivas} />
            <div className="chart-legend">
              {camposVentasActivas.map((campo) => (
                <span className={`legend-dot ${campo.className}`} key={campo.id}>
                  {campo.nombre}
                </span>
              ))}
            </div>
          </article>

          <article className="chart-card">
            <div className="chart-title">
              <h3>{nombreMetodoActivo}</h3>
              <span>${totalFiltrado.toLocaleString('es-CL')}</span>
            </div>
            <div className="payment-method-selector">
              <button className={metodoActivo === 'todos' ? 'active' : ''} onClick={() => setMetodoActivo('todos')}>
                Todos
              </button>
              {metodosPago.map((metodo) => (
                <button
                  className={metodoActivo === metodo.id ? 'active' : ''}
                  onClick={() => setMetodoActivo(metodo.id)}
                  key={metodo.id}
                >
                  {metodo.nombre}
                </button>
              ))}
            </div>
            <div className="report-date-control chart-date-filter">
              <label>Desde <input type="date" value={fechaInicioGraficoEfectiva} max={fechaFinGraficoEfectiva || undefined} onChange={(evento) => setFechaInicioGrafico(evento.target.value)} className="field" /></label>
              <label>Hasta <input type="date" value={fechaFinGraficoEfectiva} min={fechaInicioGraficoEfectiva || undefined} onChange={(evento) => setFechaFinGrafico(evento.target.value)} className="field" /></label>
              <button type="button" className="btn btn-secondary" onClick={restablecerFechasGrafico}>Restablecer fechas</button>
            </div>
            <Barras datos={datosMetodosPago} campos={camposMetodosActivos} />
            <div className="payment-summary compact">
              {totalMetodos.map((metodo) => (
                <div className={`payment-summary-row ${metodoActivo === metodo.id ? 'active' : ''}`} key={metodo.id}>
                  <span className={`legend-dot bar-pay-${metodo.id}`}>{metodo.nombre}</span>
                  <strong>${metodo.total.toLocaleString('es-CL')}</strong>
                </div>
              ))}
            </div>

            <section data-tour="admin-reporte" className="report-panel">
              <div className="analytics-head">
                <div>
                  <p className="eyebrow">Reportes</p>
                  <h2>Descargar reporte PDF</h2>
                </div>
              </div>
              <div className="report-field">
                  <h4>Período</h4>
                  <div className="period-toggle">
                    <button className={reportePeriodo === 'diario' ? 'active' : ''} onClick={() => cambiarPeriodoReporte('diario')}>
                      Diario
                    </button>
                    <button className={reportePeriodo === 'semanal' ? 'active' : ''} onClick={() => cambiarPeriodoReporte('semanal')}>
                      Semanal
                    </button>
                    <button className={reportePeriodo === 'mensual' ? 'active' : ''} onClick={() => cambiarPeriodoReporte('mensual')}>
                      Mensual
                    </button>
                    <button className={reportePeriodo === 'anual' ? 'active' : ''} onClick={() => cambiarPeriodoReporte('anual')}>
                      Anual
                    </button>
                  </div>
                </div>

              <div className="report-options">
                <div className="report-field">
                  <h4>
                    {reportePeriodo === 'mensual'
                      ? 'Seleccionar mes'
                      : reportePeriodo === 'anual'
                        ? 'Seleccionar año'
                        : reportePeriodo === 'semanal'
                          ? 'Seleccionar una fecha de la semana'
                          : 'Seleccionar fecha'}
                  </h4>
                  <p className="muted">
                    {reportePeriodo === 'mensual'
                      ? 'El reporte incluirá todas las ventas del mes seleccionado.'
                      : reportePeriodo === 'anual'
                        ? 'El reporte incluirá todas las ventas del año seleccionado.'
                        : reportePeriodo === 'semanal'
                          ? 'El reporte incluirá la semana de la fecha seleccionada.'
                          : 'Selecciona el día del que deseas descargar el reporte.'}
                  </p>
                  <div className="report-date-control">
                    {reportePeriodo === 'mensual' ? (
                      <input
                        type="month"
                        value={mesReporte}
                        onChange={(e) => setMesReporte(e.target.value)}
                        className="field"
                      />
                    ) : reportePeriodo === 'anual' ? (
                      <select value={anioReporte} onChange={(e) => setAnioReporte(e.target.value)} className="field">
                        {aniosReporte.map((anio) => <option value={anio} key={anio}>{anio}</option>)}
                      </select>
                    ) : (
                      <input
                        type="date"
                        value={fechaReporte}
                        onChange={(e) => setFechaReporte(e.target.value)}
                        className="field"
                      />
                    )}
                    <button type="button" className="btn btn-secondary" onClick={() => {
                      setFechaReporte('');
                      setMesReporte('');
                      setAnioReporte(String(ahora.getFullYear()));
                    }}>Restablecer fecha</button>
                  </div>
                  <p className="report-selected-period">Reporte seleccionado: {descripcionFiltroReporte()}</p>
                </div>

                <div className="report-field">
                  <h4>Local</h4>
                  <div className="local-selector in-chart">
                    {opcionesReporteLocales.map((local) => (
                      <button
                        className={reporteLocal === local.id ? 'active' : ''}
                        onClick={() => setReporteLocal(local.id)}
                        key={local.id}
                      >
                        {local.nombre}
                      </button>
                    ))}
                  </div>
                </div>

                <button className="btn btn-primary report-download" onClick={generarPDF}>
                  Descargar reporte PDF
                </button>
              </div>
            </section>
          </article>
        </div>
      </section>

      <button
        type="button"
        className="tutorial-fab"
        onClick={() => setTourActivo(true)}
        aria-label="Ver tutorial de esta pantalla"
        title="Ver tutorial de esta pantalla"
      >
        ?
      </button>
    </main>
  );
}

export default Admin;
