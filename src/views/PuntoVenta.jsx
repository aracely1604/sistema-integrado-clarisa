import React, { useEffect, useRef, useState } from 'react';
import { collection, doc, getDoc, getDocs, limit, query, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../controllers/AuthContext';
import { suscribirProductosVenta, suscribirRecetasVenta, registrarVentaConStock, registrarAutoconsumoConStock } from '../controllers/VentaControl.jsx';
import { estadoReceta, crearLineaReceta, faltantesDeStock, quitarIngredienteDelCarrito, sincronizarRecetasDelCarrito } from '../models/VentaModel';
import { crearProductoGlobal, obtenerProductoPorCodigoBarra } from '../controllers/ProductoControl';
import { ajustarStockLocal, actualizarProductoLocal, cambiarEstadoProductoLocal, crearProductoEnLocal, obtenerProductoLocal } from '../controllers/LocalProductoControl';
import BarcodeScanner from '../components/BarcodeScanner';
import { CATEGORIAS, UNIDADES_MEDIDA, convertirACantidadBase, unidadBaseDesdeUnidadMedida, etiquetaUnidadIngreso, formatStock } from '../screens/inventario/gestionProductosData';
import TourGuiado from '../components/TourGuiado';
import '../styles/views/pointOfSale.css';

const metodosBase = ['Débito', 'Efectivo', 'Transferencia'];

const SECCION_UNITARIOS = 'Productos unitarios';
const SECCION_GRANEL = 'Productos a granel';
const SECCION_RECETAS = 'Recetas';

// Unidad base en la que se guarda el stock del producto: 'g' | 'ml' | 'uds'.
const unidadBaseDe = (producto) => unidadBaseDesdeUnidadMedida(String(producto.unidadMedida ?? '').trim().toLowerCase());
const esGranel = (producto) => ['g', 'ml'].includes(unidadBaseDe(producto));

// Granel: el stock está en g/ml, pero se muestra en kg/lt.
const etiquetaGranel = etiquetaUnidadIngreso; // 'g' -> kg, 'ml' -> lt
const formatearGranel = (cantidadBase, base) => (
  `${(Number(cantidadBase) / 1000).toLocaleString('es-CL', { maximumFractionDigits: 3 })} ${etiquetaGranel(base)}`
);
// Regla de 3: si 1 kg (1000 g) cuesta `precioPorUnidad`, ¿cuántos g/ml se llevan con `monto` pesos?
const montoABase = (monto, precioPorUnidad) => Math.round((Number(monto) * 1000) / Number(precioPorUnidad));

const subtotalLinea = (item) => (item.esGranel ? item.monto : item.precio * (item.cantidad || 1));

const formatearFechaHora = (fecha) => {
  return fecha.toLocaleString('es-CL', {
    dateStyle: 'short',
    timeStyle: 'medium',
  });
};

// Tour guiado del punto de venta (HU-50). Lo usan Almacén, Cafetería y Comida Rápida.
// Los pasos cuyo elemento no exista en la pantalla activa se omiten automáticamente.
const crearPasosTourCaja = (esComidaRapida) => [
  { target: '.dashboard-topbar .admin-actions', content: 'Accesos de la parte superior: "Inventario" (para cajeros) abre el inventario, "Volver" regresa a la pantalla anterior, tu foto abre tu perfil y "Cerrar sesión" termina tu sesión.' },
  { target: '[data-tour="caja-pedidos-online"]', content: 'Abre el monitor de pedidos online: puedes filtrarlos por estado y ver el detalle de cada uno.' },
  { target: '[data-tour="perfil"]', content: 'Tu perfil: toca tu foto para cambiarla y para editar tu correo y tu teléfono.' },
  { target: '[data-tour="caja-estado"]', content: 'Estado de tu caja. Para vender, primero ingresa el efectivo con el que empiezas el día y presiona "Abrir caja"; al terminar tu turno usa "Cerrar caja". Con la caja cerrada no se pueden agregar productos.' },
  { target: '[data-tour="caja-autoconsumo"]', content: 'Autoconsumo: "Registrar autoconsumo" anota los productos que consumes (tu credencial virtual corresponde a tu RUT) y "Firmar resumen diario" confirma tu registro al terminar el turno. No se suma a una venta de cliente.' },
  { target: '[data-tour="caja-productos"]', content: 'Presiona un producto para agregarlo al carrito; cada uno muestra su precio y su stock. También puedes agregarlo con un lector de código de barras. Solo funciona con la caja abierta y si el producto tiene stock.' },
  {
    target: '[data-tour="caja-carrito"]',
    content: esComidaRapida
      ? 'Aquí aparecen los productos que vas agregando. "Eliminar" o "Quitar uno" corrige un producto, y si el producto tiene ingredientes puedes presionar uno para quitarlo.'
      : 'Aquí aparecen los productos que vas agregando. "Eliminar" o "Quitar uno" corrige un producto.',
  },
  { target: '[data-tour="caja-total"]', content: 'El total de la venta se calcula solo con lo que hay en el carrito.' },
  { target: '[data-tour="caja-pago"]', content: 'Elige el método de pago. Si es efectivo, ingresa el monto recibido y el sistema calcula el vuelto. Luego presiona "Registrar pago".' },
];

function PuntoVenta({ localId, localNombre, usuario, notify, metodosPago = metodosBase }) {
  const [catalogoLocal, setProductos] = useState([]);
  const [recetasVenta, setRecetasVenta] = useState([]); // recetas activas de este local (en vivo)
  // Todo lo que se muestra y se vende en caja (unitarios, granel y recetas) pasa primero por
  // este filtro: solo aparecen los productos con venta en true. `catalogoLocal` conserva
  // la lista completa para el escáner ("no existe" vs "no está a la venta") y para el stock y las
  // recetas, cuyos ingredientes pueden tener venta en false.
  const productos = catalogoLocal.filter((p) => p.venta);
  const [guardandoVenta, setGuardandoVenta] = useState(false);
  const [carrito, setCarrito] = useState([]);
  const [cajaAbierta, setCajaAbierta] = useState(false);
  const [cajaActual, setCajaActual] = useState(null);
  const [metodoPago, setMetodoPago] = useState(metodosPago[0] || '');
  const [montoEfectivo, setMontoEfectivo] = useState('');
  const [efectivoInicial, setEfectivoInicial] = useState('');
  const [mostrarCierreTurno, setMostrarCierreTurno] = useState(false);
  const [efectivoContadoCierre, setEfectivoContadoCierre] = useState('');
  const [guardandoCierre, setGuardandoCierre] = useState(false);
  const [cajaSincronizada, setCajaSincronizada] = useState(false);
  const [mostrarAlertaInicio, setMostrarAlertaInicio] = useState(false);
  const [alertaInicialMostrada, setAlertaInicialMostrada] = useState(false);
  const [mostrarAutoconsumo, setMostrarAutoconsumo] = useState(false);
  const [mostrarFirma, setMostrarFirma] = useState(false);
  const [codigoNuevoPendiente, setCodigoNuevoPendiente] = useState('');
  const [destinoProductoNuevo, setDestinoProductoNuevo] = useState('venta');
  const [mostrarFormularioProductoNuevo, setMostrarFormularioProductoNuevo] = useState(false);
  const [guardandoProductoNuevo, setGuardandoProductoNuevo] = useState(false);
  const [formProductoNuevo, setFormProductoNuevo] = useState({
    nombre: '', categoria: '', unidadMedida: 'unidad', precioVenta: '', stockInicial: '1',
  });
  const [autoconsumo, setAutoconsumo] = useState([]);
  const [busquedaAutoconsumo, setBusquedaAutoconsumo] = useState('');
  const [granelId, setGranelId] = useState(null);     // producto a granel abierto en la pestaña flotante
  const [granelMonto, setGranelMonto] = useState('');  // monto ($) escrito en la pestaña flotante
  const [seccionProductoActiva, setSeccionProductoActiva] = useState(SECCION_UNITARIOS);
  const [paginaProductos, setPaginaProductos] = useState(0);
  const [categoriaProductoActiva, setCategoriaProductoActiva] = useState('Todas');
  const [busquedaProducto, setBusquedaProducto] = useState('');
  const [aceptaFirma, setAceptaFirma] = useState(false);
  const [firmaDibujada, setFirmaDibujada] = useState(false);
  const firmaCanvasRef = useRef(null);
  const dibujandoFirmaRef = useRef(false);
  const { usuario: trabajador } = useAuth();
  const [ahora, setAhora] = useState(new Date());
  const sesion = JSON.parse(localStorage.getItem("sesion")) || {};
  const nombre = sesion.nombre || "";
  const apellido = sesion.apellido || "";


  useEffect(() => {
    const reloj = setInterval(() => setAhora(new Date()), 1000);
    return () => clearInterval(reloj);
  }, []);

  // Productos activos del local (nombre desde el nodo global, precio y stock
  // desde locales/{local}/productos). Se actualiza en vivo.
  useEffect(() => {
    setProductos([]);
    const desuscribir = suscribirProductosVenta(localId, setProductos);
    return desuscribir;
  }, [localId]);

  // Recetas asignadas y activas en este local. Se actualizan solas si cambia la receta,
  // su asignación o su estado.
  useEffect(() => {
    setRecetasVenta([]);
    const desuscribir = suscribirRecetasVenta(localId, setRecetasVenta);
    return desuscribir;
  }, [localId]);

  // Si cambia la asignación de ingredientes de una receta que ya está en el carrito,
  // la línea toma el cambio (así el pago descuenta el producto vigente).
  useEffect(() => {
    setCarrito((actual) => sincronizarRecetasDelCarrito(actual, recetasVenta, catalogoLocal));
  }, [recetasVenta, catalogoLocal]);

  useEffect(() => {
    const sincronizarCaja = async () => {
      const cajas = JSON.parse(localStorage.getItem('cajas')) || [];
      const cajaEncontrada = cajas.find((caja) => caja.local === localId && caja.usuario === usuario && caja.estado !== 'cerrada');

      if (cajaEncontrada?.id) {
        try {
          const cajaRemota = await getDoc(doc(db, 'cajas', cajaEncontrada.id));
          if (cajaRemota.exists() && cajaRemota.data().estado === 'cerrada') {
            const cajasActualizadas = cajas.filter((caja) => caja.id !== cajaEncontrada.id);
            guardarCajas(cajasActualizadas);
            setCajaActual(null);
            setCajaAbierta(false);
            setCajaSincronizada(true);
            return;
          }
        } catch (error) {
          console.error('No se pudo sincronizar caja con Firebase:', error);
        }
      }

      if (!cajaEncontrada) {
        try {
          const consulta = query(
            collection(db, 'cajas'),
            where('local', '==', localId),
            where('usuario', '==', usuario),
            where('estado', '==', 'abierta'),
            limit(1),
          );
          const resultado = await getDocs(consulta);

          if (!resultado.empty) {
            const cajaRemota = { id: resultado.docs[0].id, ...resultado.docs[0].data() };
            guardarCajas([...cajas.filter((caja) => caja.id !== cajaRemota.id), cajaRemota]);
            setCajaActual(cajaRemota);
            setCajaAbierta(true);
            setCajaSincronizada(true);
            return;
          }
        } catch (error) {
          console.error('No se pudieron cargar cajas abiertas desde Firebase:', error);
        }
      }

      setCajaActual(cajaEncontrada || null);
      setCajaAbierta(Boolean(cajaEncontrada));
      setCajaSincronizada(true);
    };

    sincronizarCaja();
    const intervalo = setInterval(sincronizarCaja, 2500);
    window.addEventListener('cajas-actualizadas', sincronizarCaja);

    return () => {
      clearInterval(intervalo);
      window.removeEventListener('cajas-actualizadas', sincronizarCaja);
    };
  }, [localId, usuario]);

  useEffect(() => {
    if (cajaSincronizada && !cajaAbierta && !alertaInicialMostrada) {
      setMostrarAlertaInicio(true);
      setAlertaInicialMostrada(true);
    }
  }, [cajaAbierta, cajaSincronizada, alertaInicialMostrada]);

  const esComidaRapida = localId === 'comidaRapida';
  const total = carrito.reduce((suma, producto) => suma + subtotalLinea(producto), 0);
  const montoPagado = Number(montoEfectivo);
  const vuelto = metodoPago === 'Efectivo' && montoPagado >= total ? montoPagado - total : 0;

  const ventasCajaActual = cajaActual?.id
    ? (JSON.parse(localStorage.getItem('ventas')) || []).filter((venta) => venta.cajaId === cajaActual.id && venta.tipo !== 'autoconsumo')
    : [];
  const normalizarMetodoPago = (valor) => String(valor || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const ventasEfectivoCaja = ventasCajaActual.filter((venta) => normalizarMetodoPago(venta.metodoPago) === 'efectivo');
  const totalVentasEfectivoCaja = ventasEfectivoCaja.reduce((suma, venta) => suma + Number(venta.total || 0), 0);
  const resumenMetodosPago = Object.values(ventasCajaActual.reduce((resumen, venta) => {
    const metodo = String(venta.metodoPago || 'No indicado').trim() || 'No indicado';
    const clave = normalizarMetodoPago(metodo) || 'no indicado';
    resumen[clave] = { metodo, total: (resumen[clave]?.total || 0) + Number(venta.total || 0), cantidad: (resumen[clave]?.cantidad || 0) + 1 };
    return resumen;
  }, {}));
  const metodosCierre = [...new Map([...metodosPago, ...resumenMetodosPago.map((item) => item.metodo)]
    .map((metodo) => [normalizarMetodoPago(metodo) || 'no indicado', metodo])).values()]
    .map((metodo) => resumenMetodosPago.find((item) => normalizarMetodoPago(item.metodo) === normalizarMetodoPago(metodo)) || { metodo, total: 0, cantidad: 0 });
  const totalVentasCaja = ventasCajaActual.reduce((suma, venta) => suma + Number(venta.total || 0), 0);
  const autoconsumosCajaActual = cajaActual?.id
    ? (JSON.parse(localStorage.getItem('autoconsumos')) || []).filter((registro) => (
      registro.cajaId === cajaActual.id
      || (!registro.cajaId
        && registro.local === localId
        && registro.trabajadorId === (trabajador?.uid || trabajador?.rut || usuario)
        && new Date(registro.fecha || 0).getTime() >= new Date(cajaActual.abiertaDesde || 0).getTime())
    ))
    : [];
  const totalAutoconsumoCierre = autoconsumosCajaActual.reduce((suma, registro) => suma + Number(registro.total || 0), 0);
  const efectivoEsperadoCierre = Number(cajaActual?.efectivoInicial || 0) + totalVentasEfectivoCaja;
  const efectivoIngresadoCierre = efectivoContadoCierre === '' ? null : Number(efectivoContadoCierre);
  const diferenciaCierre = efectivoIngresadoCierre === null ? null : efectivoIngresadoCierre - efectivoEsperadoCierre;

  const guardarCajas = (cajas) => {
    localStorage.setItem('cajas', JSON.stringify(cajas));
    window.dispatchEvent(new Event('cajas-actualizadas'));
  };

  const abrirCaja = async () => {
    const cajas = JSON.parse(localStorage.getItem('cajas')) || [];
    const existeCaja = cajas.find((caja) => caja.local === localId && caja.usuario === usuario);

    if (existeCaja) {
      setCajaActual(existeCaja);
      setCajaAbierta(true);
      notify('La caja ya está abierta.', 'info');
      return true;
    }

    const montoInicial = Number(efectivoInicial);
    if (efectivoInicial === '' || Number.isNaN(montoInicial) || montoInicial < 0) {
      notify('Ingresa el efectivo inicial disponible en la caja.', 'error');
      return false;
    }

    const nuevaCaja = {
      id: `${localId}-${usuario}-${Date.now()}`,
      local: localId,
      localNombre,
      usuario,
      uid: trabajador?.uid || null,
      nombre,
      apellido,
      efectivoInicial: montoInicial,
      estado: 'abierta',
      abiertaDesde: new Date().toISOString(),
    };

    guardarCajas([...cajas, nuevaCaja]);
    setCajaActual(nuevaCaja);
    setCajaAbierta(true);
    setEfectivoInicial('');

    try {
      await setDoc(doc(db, 'cajas', nuevaCaja.id), nuevaCaja);
      notify(`Caja de ${localNombre} abierta por ${nombre} ${apellido}.`, 'success');
    } catch (error) {
      console.error('Error al guardar apertura de caja en Firebase:', error);
      notify('Caja abierta localmente, pero no se pudo guardar en Firebase.', 'error');
    }

    return true;
  };

  const agregarAutoconsumo = (producto) => {
    const cantidadSeleccionada = autoconsumo.find((item) => (
      item.id && producto.id ? item.id === producto.id : item.nombre === producto.nombre
    ))?.cantidad || 0;
    const stockDisponible = Math.max(0, Number(producto.stockActual) || 0);
    if (cantidadSeleccionada >= stockDisponible) {
      notify(`No se puede elegir ${producto.nombre} porque no tiene stock disponible.`, 'error');
      return;
    }
    setAutoconsumo((actual) => {
      const indice = actual.findIndex((item) => (item.id && producto.id ? item.id === producto.id : item.nombre === producto.nombre));
      return indice === -1
        ? [...actual, { ...producto, cantidad: 1 }]
        : actual.map((item, index) => index === indice ? { ...item, cantidad: item.cantidad + 1 } : item);
    });
  };

  const quitarAutoconsumo = (producto) => {
    setAutoconsumo((actual) => actual.flatMap((item) => {
      const esMismoProducto = item.id && producto.id ? item.id === producto.id : item.nombre === producto.nombre;
      if (!esMismoProducto) return [item];
      return item.cantidad > 1 ? [{ ...item, cantidad: item.cantidad - 1 }] : [];
    }));
  };

  const totalAutoconsumo = autoconsumo.reduce((suma, item) => suma + item.precio * item.cantidad, 0);
  const consultaAutoconsumo = busquedaAutoconsumo.trim().toLocaleLowerCase('es');
  const productosAutoconsumoVisibles = productos.filter((producto) => {
    if (esGranel(producto)) return false;
    const codigo = String(producto.codigoBarra ?? producto.codigo ?? producto.codigoDeBarras ?? '').toLocaleLowerCase('es');
    return !consultaAutoconsumo || String(producto.nombre || '').toLocaleLowerCase('es').includes(consultaAutoconsumo) || codigo.includes(consultaAutoconsumo);
  });
  const identificadorTrabajador = trabajador?.uid || trabajador?.rut || usuario;
  const diaLocalChile = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());
  const consumosPersonalesHoy = (JSON.parse(localStorage.getItem('autoconsumos')) || []).filter((registro) => (
    registro.trabajadorId === identificadorTrabajador
    && new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date(registro.fecha || Date.now())) === diaLocalChile
  ));
  const totalPersonalHoy = consumosPersonalesHoy.reduce((suma, registro) => suma + Number(registro.total || 0), 0);
  // Unitarios: unidadMedida "unidad". A granel: g/ml. (`productos` ya viene sin los de usoReceta.)
  // Recetas: las asignadas y activas en este local (no son productos: descuentan sus ingredientes).
  const seccionesProductos = [
    { titulo: SECCION_UNITARIOS, items: productos.filter((p) => !esGranel(p)) },
    { titulo: SECCION_GRANEL, items: productos.filter((p) => esGranel(p)) },
    { titulo: SECCION_RECETAS, items: recetasVenta },
  ];
  const seccionActual = seccionesProductos.find((seccion) => seccion.titulo === seccionProductoActiva);

  // Pestaña flotante de producto a granel (agregar o editar)
  const productoGranel = granelId ? productos.find((p) => p.id === granelId) : null;
  const baseGranel = productoGranel ? unidadBaseDe(productoGranel) : null;
  const lineaGranel = granelId ? carrito.find((item) => item.id === granelId && item.esGranel) : null;
  const cantidadGranel = productoGranel && Number(granelMonto) > 0 && productoGranel.precio > 0
    ? montoABase(granelMonto, productoGranel.precio)
    : 0;

  const registrarAutoconsumo = async () => {
    if (autoconsumo.length === 0) {
      notify('Selecciona al menos un producto para registrar el autoconsumo.', 'error');
      return;
    }
    if (!trabajador?.rut) {
      notify('No tienes un RUT registrado. Solicita a administración que lo complete antes de registrar un autoconsumo.', 'error');
      return;
    }

    const registro = {
      id: `autoconsumo-${Date.now()}`,
      trabajadorId: identificadorTrabajador,
      trabajadorNombre: [trabajador?.nombre, trabajador?.apellido].filter(Boolean).join(' ') || usuario,
      trabajadorRut: trabajador?.rut || '',
      local: localId,
      localNombre,
      cajaId: cajaActual?.id || null,
      productos: autoconsumo,
      total: totalAutoconsumo,
      usuario: identificadorTrabajador,
      credencial: 'rut',
      codigoCredencial: trabajador.rut,
      fecha: new Date().toISOString(),
      firmaEstado: 'pendiente',
    };
    try {
      await registrarAutoconsumoConStock(localId, registro);
    } catch (error) {
      if (error.faltantes) {
        const detalle = error.faltantes
          .map((f) => `${f.nombre} (disponible: ${f.disponible}, solicitado: ${f.pedido})`)
          .join(', ');
        notify(`Stock insuficiente para el autoconsumo: ${detalle}.`, 'error');
      } else {
        console.error('No se pudo registrar el autoconsumo ni descontar stock:', error);
        notify('No se pudo registrar el autoconsumo. No se descontó stock; inténtalo nuevamente.', 'error');
      }
      return;
    }

    const registros = JSON.parse(localStorage.getItem('autoconsumos')) || [];
    localStorage.setItem('autoconsumos', JSON.stringify([...registros, registro]));
    const ventas = JSON.parse(localStorage.getItem('ventas')) || [];
    localStorage.setItem('ventas', JSON.stringify([...ventas, { ...registro, tipo: 'autoconsumo', metodoPago: 'Autoconsumo' }]));
    window.dispatchEvent(new Event('autoconsumos-actualizados'));
    window.dispatchEvent(new Event('ventas-actualizadas'));
    setAutoconsumo([]);
    setMostrarAutoconsumo(false);
    notify('Autoconsumo registrado. Quedará pendiente de tu firma diaria.', 'success');
  };

  const firmarResumenDiario = async () => {
    if (!aceptaFirma || !firmaDibujada) {
      notify('Confirma el resumen y dibuja tu firma antes de continuar.', 'error');
      return;
    }
    const hoyFirma = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());
    const firma = {
      id: `firma-autoconsumo-${Date.now()}`,
      trabajadorId: identificadorTrabajador,
      trabajadorNombre: [trabajador?.nombre, trabajador?.apellido].filter(Boolean).join(' ') || usuario,
      fecha: hoyFirma,
      firmadaEn: new Date().toISOString(),
      local: localId,
      aceptada: true,
      firmaDigital: firmaCanvasRef.current?.toDataURL('image/png') || null,
      resumenConsumo: {
        cantidadRegistros: consumosPersonalesHoy.length,
        total: totalPersonalHoy,
        productos: consumosPersonalesHoy.flatMap((registro) => (registro.productos || []).map((producto) => ({
          nombre: producto.nombre,
          cantidad: Number(producto.cantidad || 0),
          subtotal: Number(producto.precio || 0) * Number(producto.cantidad || 0),
        }))),
        registros: consumosPersonalesHoy.map((registro) => ({
          id: registro.id,
          localNombre: registro.localNombre || registro.local || '',
          fecha: registro.fecha,
          total: Number(registro.total || 0),
          productos: registro.productos || [],
        })),
      },
    };
    const firmas = JSON.parse(localStorage.getItem('firmasAutoconsumo')) || [];
    localStorage.setItem('firmasAutoconsumo', JSON.stringify([...firmas, firma]));
    window.dispatchEvent(new Event('autoconsumos-actualizados'));
    try {
      await setDoc(doc(db, 'firmasAutoconsumo', firma.id), firma);
    } catch (error) {
      console.error('No se pudo guardar la firma en Firebase:', error);
    }
    setAceptaFirma(false);
    setFirmaDibujada(false);
    setMostrarFirma(false);
    notify('Resumen diario de autoconsumos firmado.', 'success');
  };

  const posicionFirma = (evento) => {
    const canvas = firmaCanvasRef.current;
    const rect = canvas.getBoundingClientRect();
    return {
      x: (evento.clientX - rect.left) * (canvas.width / rect.width),
      y: (evento.clientY - rect.top) * (canvas.height / rect.height),
    };
  };

  const iniciarFirma = (evento) => {
    const canvas = firmaCanvasRef.current;
    if (!canvas) return;
    const contexto = canvas.getContext('2d');
    const { x, y } = posicionFirma(evento);
    evento.currentTarget.setPointerCapture?.(evento.pointerId);
    contexto.beginPath();
    contexto.moveTo(x, y);
    dibujandoFirmaRef.current = true;
  };

  const dibujarFirma = (evento) => {
    if (!dibujandoFirmaRef.current) return;
    const canvas = firmaCanvasRef.current;
    const contexto = canvas.getContext('2d');
    const { x, y } = posicionFirma(evento);
    contexto.lineWidth = 2.4;
    contexto.lineCap = 'round';
    contexto.strokeStyle = '#0f172a';
    contexto.lineTo(x, y);
    contexto.stroke();
    setFirmaDibujada(true);
  };

  const limpiarFirma = () => {
    const canvas = firmaCanvasRef.current;
    canvas?.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    setFirmaDibujada(false);
  };

  const cerrarCaja = async () => {
    if (carrito.length > 0) {
      notify('Vacía el carrito antes de cerrar caja.', 'error');
      return;
    }

    setEfectivoContadoCierre('');
    setMostrarCierreTurno(true);
  };

  const confirmarCierreTurno = async () => {
    if (efectivoContadoCierre === '' || !Number.isFinite(efectivoIngresadoCierre) || efectivoIngresadoCierre < 0) {
      notify('Ingresa el efectivo contado para realizar el cuadre.', 'error');
      return;
    }
    const cajas = JSON.parse(localStorage.getItem('cajas')) || [];
    const cajaParaCerrar = cajaActual || cajas.find((caja) => caja.local === localId && caja.usuario === usuario);
    if (!cajaParaCerrar?.id) {
      notify('No se encontró la caja abierta para guardar el cuadre.', 'error');
      return;
    }

    setGuardandoCierre(true);
    const cerradaEn = new Date().toISOString();
    const diferenciaAbsoluta = Math.abs(diferenciaCierre);
    const tipoAlertaCierre = diferenciaCierre > 0 ? 'cierre_caja_sobrante' : 'cierre_caja_faltante';
    const descripcionDiferencia = diferenciaCierre > 0 ? 'sobrante' : 'faltante';
    try {
      const lote = writeBatch(db);
      lote.update(doc(db, 'cajas', cajaParaCerrar.id), {
        estado: 'cerrada',
        cerradaEn,
        cerradaPor: usuario,
        totalVentas: totalVentasCaja,
        ventasEfectivo: totalVentasEfectivoCaja,
        ventasPorMetodo: Object.fromEntries(metodosCierre.map((item) => [normalizarMetodoPago(item.metodo) || 'no_indicado', item.total])),
        autoconsumoTotal: totalAutoconsumoCierre,
        autoconsumoCantidad: autoconsumosCajaActual.length,
        efectivoEsperado: efectivoEsperadoCierre,
        efectivoContado: efectivoIngresadoCierre,
        diferenciaCaja: diferenciaCierre,
        estadoCuadre: diferenciaCierre === 0 ? 'cuadrado' : diferenciaCierre > 0 ? 'sobrante' : 'faltante',
      });
      if (diferenciaCierre !== 0) {
        const nombreCajero = [trabajador?.nombre || nombre, trabajador?.apellido || apellido].filter(Boolean).join(' ').trim() || usuario;
        lote.set(doc(collection(db, 'notificacionesAdmin')), {
          tipo: tipoAlertaCierre,
          titulo: diferenciaCierre > 0 ? 'Sobrante en cierre de caja' : 'Faltante en cierre de caja',
          mensaje: `El cierre de ${localNombre} de ${nombreCajero} registró un ${descripcionDiferencia} de $${diferenciaAbsoluta.toLocaleString('es-CL')}.`,
          local: localId,
          localNombre,
          cajaId: cajaParaCerrar.id,
          cajero: usuario,
          cajeroNombre: nombreCajero,
          efectivoEsperado: efectivoEsperadoCierre,
          efectivoContado: efectivoIngresadoCierre,
          diferenciaCaja: diferenciaCierre,
          ventasPorMetodo: Object.fromEntries(metodosCierre.map((item) => [normalizarMetodoPago(item.metodo) || 'no_indicado', item.total])),
          autoconsumoTotal: totalAutoconsumoCierre,
          leida: false,
          creadaEn: cerradaEn,
        });
      }
      await lote.commit();
      guardarCajas(cajas.filter((caja) => !(caja.local === localId && caja.usuario === usuario)));
      setCajaActual(null);
      setCajaAbierta(false);
      setMostrarCierreTurno(false);
      notify(diferenciaCierre === 0
        ? 'Turno cerrado con cuadre exacto.'
        : `Turno cerrado con ${descripcionDiferencia} de $${diferenciaAbsoluta.toLocaleString('es-CL')}. Se notificó al administrador.`, diferenciaCierre === 0 ? 'success' : 'error');
    } catch (error) {
      console.error('Error al guardar cierre y cuadre de caja en Firebase:', error);
      notify('No se pudo guardar el cuadre en Firebase. La caja sigue abierta.', 'error');
    } finally {
      setGuardandoCierre(false);
    }
  };

  // Texto de un faltante de stock, siempre en kg / lt (nunca en g / ml).
  const textoFaltante = (f) => {
    const producto = catalogoLocal.find((p) => p.id === f.id);
    const base = producto ? unidadBaseDe(producto) : 'uds';
    return `${f.nombre} (disponible: ${formatStock(f.disponible, base)}, necesario: ${formatStock(f.pedido, base)})`;
  };

  // Receta: se agrega al carrito igual que un producto. El stock se valida contra TODO el carrito
  // (los ingredientes que comparten producto se suman); el descuento real ocurre una sola vez,
  // al registrar el pago.
  const agregarReceta = (receta) => {
    if (!cajaAbierta) {
      notify('Debes abrir caja antes de agregar productos.', 'error');
      return;
    }

    const estado = estadoReceta(receta, catalogoLocal);
    if (!estado.configurada) {
      const detalle = estado.sinConfigurar.length > 0 ? ` Revisa: ${estado.sinConfigurar.join(', ')}.` : '';
      notify(`${receta.nombre} no está totalmente configurada.${detalle}`, 'error');
      return;
    }

    const nuevaLinea = crearLineaReceta(receta, catalogoLocal);
    const indiceExistente = carrito.findIndex((item) => (
      item.esReceta
      && item.id === receta.id
      && item.ingredientes.join('|') === nuevaLinea.ingredientes.join('|')
    ));
    const siguiente = indiceExistente === -1
      ? [...carrito, nuevaLinea]
      : carrito.map((item, index) => (index === indiceExistente ? { ...item, cantidad: item.cantidad + 1 } : item));

    const faltantes = faltantesDeStock(siguiente, catalogoLocal);
    if (faltantes.length > 0) {
      notify(`Stock insuficiente para ${receta.nombre}: ${faltantes.map(textoFaltante).join(', ')}.`, 'error');
      return;
    }
    setCarrito(siguiente);
  };

  const agregarProducto = (producto) => {
    if (!cajaAbierta) {
      notify('Debes abrir caja antes de agregar productos.', 'error');
      return;
    }

    // Cuántas unidades de este producto ya hay en el carrito (sumando todas
    // sus líneas, porque en comida rápida puede haber varias con distintos
    // ingredientes) vs. el stock que hay en el local.
    const enCarrito = carrito
      .filter((item) => item.id === producto.id)
      .reduce((suma, item) => suma + (item.cantidad || 1), 0);

    if (enCarrito >= producto.stockActual) {
      notify(`Stock insuficiente de ${producto.nombre} (disponible: ${producto.stockActual}).`, 'error');
      return;
    }

    const ingredientesBase = producto.ingredientes || [];
    setCarrito((actual) => {
      const indiceExistente = actual.findIndex((item) => (
        item.id === producto.id
        && (item.ingredientes || []).join('|') === ingredientesBase.join('|')
      ));

      if (indiceExistente === -1) {
        return [...actual, {
          ...producto,
          cantidad: 1,
          ingredientes: [...ingredientesBase],
          ingredientesBase,
        }];
      }

      return actual.map((item, index) => (
        index === indiceExistente ? { ...item, cantidad: item.cantidad + 1 } : item
      ));
    });
  };

  // Producto a granel: al tocarlo se abre una pestaña flotante donde el cajero escribe cuántos
  // pesos quiere llevar el cliente. Con una regla de 3 sobre el precio por kg/lt se calcula
  // cuántos g/ml se descuentan del inventario. Si ya está en el carrito, se abre para editarlo.
  const abrirGranel = (producto) => {
    if (!cajaAbierta) {
      notify('Debes abrir caja antes de agregar productos.', 'error');
      return;
    }
    const linea = carrito.find((item) => item.id === producto.id && item.esGranel);
    setGranelMonto(linea ? String(linea.monto) : '');
    setGranelId(producto.id);
  };

  const editarGranelDesdeCarrito = (item) => {
    const vivo = productos.find((p) => p.id === item.id);
    if (!vivo) {
      notify(`${item.nombre} ya no está disponible en este local.`, 'error');
      return;
    }
    abrirGranel(vivo);
  };

  const cerrarGranel = () => {
    setGranelId(null);
    setGranelMonto('');
  };

  const confirmarGranel = (evento) => {
    evento?.preventDefault();
    if (!productoGranel) {
      cerrarGranel();
      return;
    }

    const monto = Math.round(Number(granelMonto));
    if (!monto || monto <= 0) {
      notify(`Ingresa el monto a comprar de ${productoGranel.nombre}.`, 'error');
      return;
    }
    if (!(productoGranel.precio > 0)) {
      notify(`${productoGranel.nombre} no tiene precio de venta definido.`, 'error');
      return;
    }

    const cantidadBase = montoABase(monto, productoGranel.precio);
    if (cantidadBase < 1) {
      notify('El monto es demasiado bajo para el precio de este producto.', 'error');
      return;
    }
    if (cantidadBase > productoGranel.stockActual) {
      notify(`Stock insuficiente de ${productoGranel.nombre} (disponible: ${formatearGranel(productoGranel.stockActual, baseGranel)}).`, 'error');
      return;
    }

    // Una sola línea por producto a granel: agregar crea la línea, editar la reemplaza.
    setCarrito((actual) => (lineaGranel
      ? actual.map((item) => (item.id === productoGranel.id && item.esGranel
        ? { ...item, precio: productoGranel.precio, monto, cantidadBase }
        : item))
      : [...actual, {
        ...productoGranel,
        esGranel: true,
        unidadBase: baseGranel,
        cantidad: 1,
        monto,
        cantidadBase,
        ingredientes: [],
        ingredientesBase: [],
      }]));
    cerrarGranel();
  };

  const quitarGranelDelCarrito = () => {
    setCarrito((actual) => actual.filter((item) => !(item.id === granelId && item.esGranel)));
    cerrarGranel();
  };

  // La pistola envía el código como teclado y termina con Enter. El catálogo
  // de ventas ya incluye codigoBarra, por lo que se puede resolver localmente.
  const manejarCodigoEscaneado = (codigo) => {
    const codigoBuscado = codigo.trim();
    const producto = catalogoLocal.find(
      (item) => String(item.codigoBarra ?? '').trim() === codigoBuscado,
    );

    if (!producto) {
      notify('Producto no encontrado.', 'error');
      return;
    }

    if (!producto.venta) {
      notify(`${producto.nombre} no está disponible para la venta.`, 'error');
      return;
    }

    if (esGranel(producto)) {
      if (mostrarAutoconsumo) {
        notify(`${producto.nombre} es a granel: no se puede registrar en el autoconsumo.`, 'error');
      } else {
        abrirGranel(producto);
      }
      return;
    }

    if (mostrarAutoconsumo) {
      agregarAutoconsumo(producto);
      return;
    }

    if (!cajaAbierta) {
      notify('Debes abrir caja antes de agregar productos.', 'error');
      return;
    }

    if (producto.stockActual <= 0) {
      notify(`${producto.nombre} no tiene stock disponible.`, 'error');
      return;
    }

    agregarProducto(producto);
  };

  const cancelarAltaProductoNuevo = () => {
    setCodigoNuevoPendiente('');
    setMostrarFormularioProductoNuevo(false);
  };

  const guardarProductoNuevoDesdeVenta = async (event) => {
    event.preventDefault();
    if (destinoProductoNuevo === 'venta' && !cajaAbierta) {
      notify('Debes abrir caja antes de agregar productos.', 'error');
      cancelarAltaProductoNuevo();
      return;
    }

    const stockInicial = Number(formProductoNuevo.stockInicial);
    const precioVenta = Number(formProductoNuevo.precioVenta);
    if (!formProductoNuevo.nombre.trim() || !formProductoNuevo.categoria || !precioVenta || stockInicial < 1) {
      notify('Completa el nombre, la categoría, un precio válido y un stock inicial de al menos 1.', 'error');
      return;
    }

    setGuardandoProductoNuevo(true);
    try {
      // Si el alta global se completó antes de un error de red, reaprovecha
      // ese registro al reintentar en vez de crear un duplicado.
      const productoGlobalExistente = await obtenerProductoPorCodigoBarra(codigoNuevoPendiente);
      const productoGlobal = productoGlobalExistente || await crearProductoGlobal({
        nombre: formProductoNuevo.nombre.trim(),
        categoria: formProductoNuevo.categoria,
        codigoBarra: codigoNuevoPendiente,
        unidadMedida: formProductoNuevo.unidadMedida,
      });
      const unidadBase = unidadBaseDesdeUnidadMedida(formProductoNuevo.unidadMedida);
      const cantidadInicialBase = convertirACantidadBase(stockInicial, unidadBase);
      const productoLocalExistente = await obtenerProductoLocal(localId, productoGlobal.id);
      if (productoLocalExistente) {
        await actualizarProductoLocal(localId, productoGlobal.id, { stockMinimo: 0, precioVenta });
        await cambiarEstadoProductoLocal(localId, productoGlobal.id, true);
      } else {
        await crearProductoEnLocal(localId, productoGlobal.id, { stockMinimo: 0, precioVenta });
      }
      // Un reintento después de un corte de red no debe duplicar el stock.
      const stockTotalBase = productoLocalExistente
        ? (productoLocalExistente.stockActual || cantidadInicialBase)
        : cantidadInicialBase;
      await ajustarStockLocal(localId, productoGlobal.id, stockTotalBase);

      const productoVenta = {
        ...productoGlobal,
        precio: precioVenta,
        stockActual: stockTotalBase,
        stockMinimo: 0,
      };
      if (esGranel(productoVenta)) {
        notify(`${productoGlobal.nombre} se agregó al inventario. Los productos a granel se venden desde "${SECCION_GRANEL}".`, 'info');
      } else if (destinoProductoNuevo === 'autoconsumo') {
        agregarAutoconsumo(productoVenta);
        notify(`${productoGlobal.nombre} se agregó al inventario y al autoconsumo.`, 'success');
      } else {
        agregarProducto(productoVenta);
        notify(`${productoGlobal.nombre} se agregó al inventario y al carrito.`, 'success');
      }
      cancelarAltaProductoNuevo();
    } catch (error) {
      console.error('No se pudo crear el producto escaneado:', error);
      notify(error?.message || 'No se pudo agregar el producto al inventario.', 'error');
    } finally {
      setGuardandoProductoNuevo(false);
    }
  };

  // Botón "+" de una línea del carrito: reutiliza la validación de stock
  // contra el stock en vivo del producto.
  const sumarUno = (indexProducto) => {
    const item = carrito[indexProducto];

    if (item.esReceta) {
      const siguiente = carrito.map((linea, index) => (
        index === indexProducto ? { ...linea, cantidad: linea.cantidad + 1 } : linea
      ));
      const faltantes = faltantesDeStock(siguiente, catalogoLocal);
      if (faltantes.length > 0) {
        notify(`Stock insuficiente para ${item.nombre}: ${faltantes.map(textoFaltante).join(', ')}.`, 'error');
        return;
      }
      setCarrito(siguiente);
      return;
    }

    const productoVivo = productos.find((producto) => producto.id === item.id);
    const enCarrito = carrito
      .filter((linea) => linea.id === item.id)
      .reduce((suma, linea) => suma + (linea.cantidad || 1), 0);

    if (!productoVivo || enCarrito >= productoVivo.stockActual) {
      notify(`Stock insuficiente de ${item.nombre} (disponible: ${productoVivo?.stockActual ?? 0}).`, 'error');
      return;
    }

    setCarrito((actual) => actual.map((linea, index) => (
      index === indexProducto ? { ...linea, cantidad: linea.cantidad + 1 } : linea
    )));
  };

  const eliminarProducto = (indexProducto) => {
    setCarrito((actual) => {
      const producto = actual[indexProducto];
      if (!producto.esGranel && producto.cantidad > 1) {
        return actual.map((item, index) => (
          index === indexProducto ? { ...item, cantidad: item.cantidad - 1 } : item
        ));
      }
      return actual.filter((_, index) => index !== indexProducto);
    });
  };

  const quitarIngrediente = (indexProducto, ingrediente) => {
    const linea = carrito[indexProducto];
    if (linea?.esReceta && linea.ingredientes.length <= 1) {
      notify('Una receta necesita al menos un ingrediente. Si no la quieres, elimina la línea.', 'error');
      return;
    }
    // Con varias unidades en la línea, el cambio es solo para UNA (ver VentaModel).
    setCarrito((actual) => quitarIngredienteDelCarrito(actual, indexProducto, ingrediente));
  };

  const registrarPago = async () => {
    if (!cajaAbierta) {
      notify('Debes abrir caja antes de registrar el pago.', 'error');
      return;
    }

    if (carrito.length === 0) {
      notify('Agrega productos al carrito antes de pagar.', 'error');
      return;
    }

    if (!metodoPago) {
      notify('Selecciona un método de pago.', 'error');
      return;
    }

    if (['Transferencia', 'Débito', 'Debito'].includes(metodoPago) && total < 1000) {
      notify('El monto mínimo para pagar con transferencia o débito es $1.000.', 'error');
      return;
    }

    if (metodoPago === 'Efectivo' && (!montoPagado || montoPagado < total)) {
      notify('Ingresa un monto en efectivo igual o mayor al total.', 'error');
      return;
    }

    const nuevaVenta = {
      id: `${localId}-${Date.now()}`,
      cajaId: cajaActual?.id || null,
      local: localId,
      localNombre,
      usuario,
      usuarioNombre: `${nombre} ${apellido}`.trim(),
      nombreUsuario: nombre,
      apellidoUsuario: apellido,
      productos: carrito.map((item) => (item.esGranel ? {
        id: item.id,
        nombre: item.nombre,
        precio: item.precio,                       // precio por kg / lt
        cantidad: item.cantidadBase / 1000,        // kg / lt vendidos
        unidad: etiquetaGranel(item.unidadBase),
        subtotal: item.monto,
        esGranel: true,
        cantidadBase: item.cantidadBase,           // g / ml que se descuentan del inventario
        unidadBase: item.unidadBase,
        ingredientes: [],
      } : {
        id: item.id,
        nombre: item.nombre,
        precio: item.precio,                       // precio unitario
        cantidad: item.cantidad || 1,
        subtotal: item.precio * (item.cantidad || 1),
        ingredientes: item.ingredientes || [],
        ...(item.esReceta ? { esReceta: true, ingredientesReceta: item.ingredientesReceta } : {}),
      })),
      total,
      metodoPago,
      montoPagado: metodoPago === 'Efectivo' ? montoPagado : total,
      vuelto: metodoPago === 'Efectivo' ? montoPagado - total : 0,
      fecha: new Date().toISOString(),
    };

    setGuardandoVenta(true);
    try {
      // Guarda la venta y descuenta el stock en una sola transacción.
      // Si falta stock en cualquier producto, no se guarda nada.
      await registrarVentaConStock(localId, nuevaVenta);

      const ventas = JSON.parse(localStorage.getItem('ventas')) || [];
      localStorage.setItem('ventas', JSON.stringify([...ventas, nuevaVenta]));
      window.dispatchEvent(new Event('ventas-actualizadas'));

      setCarrito([]);
      setMontoEfectivo('');
      notify(`Venta registrada con ${metodoPago} por $${total.toLocaleString('es-CL')}.`, 'success');
    } catch (error) {
      if (error.faltantes) {
        const detalle = error.faltantes
          .map(textoFaltante)
          .join(', ');
        notify(`Stock insuficiente: ${detalle}. Ajusta el carrito.`, 'error');
      } else {
        console.error('Error al registrar la venta:', error);
        notify('No se pudo registrar la venta. Revisa la conexión e inténtalo de nuevo.', 'error');
      }
    } finally {
      setGuardandoVenta(false);
    }
  };

  return (
    <>
      <TourGuiado steps={crearPasosTourCaja(esComidaRapida)} />

      <BarcodeScanner onScan={manejarCodigoEscaneado} enabled={!codigoNuevoPendiente} />
      {codigoNuevoPendiente && !mostrarFormularioProductoNuevo && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="producto-nuevo-pregunta">
            <h2 id="producto-nuevo-pregunta">Producto no encontrado</h2>
            <p>El código <strong>{codigoNuevoPendiente}</strong> no está registrado. ¿Quieres agregar este producto al inventario y al {destinoProductoNuevo === 'autoconsumo' ? 'autoconsumo' : 'carrito'}?</p>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={cancelarAltaProductoNuevo}>No, cancelar</button>
              <button type="button" className="btn btn-primary" onClick={() => setMostrarFormularioProductoNuevo(true)}>Sí, agregar</button>
            </div>
          </section>
        </div>
      )}
      {codigoNuevoPendiente && mostrarFormularioProductoNuevo && (
        <div className="modal-backdrop" role="presentation">
          <form className="modal-card" role="dialog" aria-modal="true" aria-labelledby="producto-nuevo-titulo" onSubmit={guardarProductoNuevoDesdeVenta}>
            <h2 id="producto-nuevo-titulo">Datos del producto</h2>
            <p>Código escaneado: <strong>{codigoNuevoPendiente}</strong></p>
            <label className="cash-opening-field">Nombre
              <input className="field" required value={formProductoNuevo.nombre} onChange={(e) => setFormProductoNuevo((actual) => ({ ...actual, nombre: e.target.value }))} autoFocus />
            </label>
            <label className="cash-opening-field">Categoría
              <select className="field" required value={formProductoNuevo.categoria} onChange={(e) => setFormProductoNuevo((actual) => ({ ...actual, categoria: e.target.value }))}>
                <option value="">Selecciona una categoría</option>
                {CATEGORIAS.map((categoria) => <option key={categoria} value={categoria}>{categoria}</option>)}
              </select>
            </label>
            <label className="cash-opening-field">Unidad de medida
              <select className="field" value={formProductoNuevo.unidadMedida} onChange={(e) => setFormProductoNuevo((actual) => ({ ...actual, unidadMedida: e.target.value }))}>
                {UNIDADES_MEDIDA.map((unidad) => <option key={unidad.value} value={unidad.value}>{unidad.label}</option>)}
              </select>
            </label>
            <label className="cash-opening-field">Precio de venta
              <input className="field" type="number" min="1" step="1" required value={formProductoNuevo.precioVenta} onChange={(e) => setFormProductoNuevo((actual) => ({ ...actual, precioVenta: e.target.value }))} />
            </label>
            <label className="cash-opening-field">Stock inicial ({UNIDADES_MEDIDA.find((unidad) => unidad.value === formProductoNuevo.unidadMedida)?.label.toLowerCase()})
              <input className="field" type="number" min="1" step="any" required value={formProductoNuevo.stockInicial} onChange={(e) => setFormProductoNuevo((actual) => ({ ...actual, stockInicial: e.target.value }))} />
            </label>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={cancelarAltaProductoNuevo} disabled={guardandoProductoNuevo}>Cancelar</button>
              <button type="submit" className="btn btn-primary" disabled={guardandoProductoNuevo}>{guardandoProductoNuevo ? 'Guardando…' : `Crear y agregar al ${destinoProductoNuevo === 'autoconsumo' ? 'autoconsumo' : 'carrito'}`}</button>
            </div>
          </form>
        </div>
      )}
      {mostrarAlertaInicio && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal-card cash-opening-modal" role="dialog" aria-modal="true" aria-labelledby="inicio-caja-titulo">
            <h2 id="inicio-caja-titulo">Iniciar caja</h2>
            <p className="muted">Registra el efectivo disponible al comenzar el día antes de abrir la caja.</p>
            <label className="cash-opening-field" htmlFor={`efectivo-alerta-${localId}`}>
              Efectivo inicial en caja
              <input
                id={`efectivo-alerta-${localId}`}
                className="field"
                type="number"
                min="0"
                step="100"
                autoFocus
                value={efectivoInicial}
                onChange={(e) => setEfectivoInicial(e.target.value)}
                placeholder="Ej.: 20000"
              />
            </label>
            <div className="modal-actions cash-opening-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setMostrarAlertaInicio(false)}>
                Más tarde
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  const cajaAbiertaConExito = await abrirCaja();
                  if (cajaAbiertaConExito) setMostrarAlertaInicio(false);
                }}
              >
                Abrir caja
              </button>
            </div>
          </section>
        </div>
      )}
      {mostrarCierreTurno && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal-card cash-opening-modal cash-closing-modal" role="dialog" aria-modal="true" aria-labelledby="cierre-turno-titulo">
            <h2 id="cierre-turno-titulo">Cerrar turno y cuadrar caja</h2>
            <p className="muted">Revisa todos los medios de pago y el autoconsumo del turno. Cuenta el efectivo físico para compararlo con el fondo inicial y las ventas en efectivo.</p>
            <div className="cash-close-summary">
              <p><span>Fondo inicial</span><strong>${Number(cajaActual?.efectivoInicial || 0).toLocaleString('es-CL')}</strong></p>
              <p><span>Ventas en efectivo</span><strong>${totalVentasEfectivoCaja.toLocaleString('es-CL')}</strong></p>
              <p><span>Efectivo esperado</span><strong>${efectivoEsperadoCierre.toLocaleString('es-CL')}</strong></p>
              {metodosCierre.map((item) => <p key={item.metodo}><span>Ventas con {item.metodo} ({item.cantidad})</span><strong>${item.total.toLocaleString('es-CL')}</strong></p>)}
              <p><span>Autoconsumo ({autoconsumosCajaActual.length})</span><strong>${totalAutoconsumoCierre.toLocaleString('es-CL')}</strong></p>
              <p><span>Total de ventas</span><strong>${totalVentasCaja.toLocaleString('es-CL')}</strong></p>
            </div>
            <label className="cash-opening-field" htmlFor={`efectivo-contado-${localId}`}>
              Efectivo contado en caja
              <input
                id={`efectivo-contado-${localId}`}
                className="field"
                type="number"
                min="0"
                step="100"
                autoFocus
                value={efectivoContadoCierre}
                onChange={(evento) => setEfectivoContadoCierre(evento.target.value)}
                placeholder="Ej.: 85000"
              />
            </label>
            {diferenciaCierre !== null && Number.isFinite(diferenciaCierre) && <p className={`cash-close-difference ${diferenciaCierre === 0 ? 'balanced' : ''}`}>
              {diferenciaCierre === 0 ? 'Cuadre exacto' : diferenciaCierre > 0 ? 'Sobrante' : 'Faltante'}: <strong>${Math.abs(diferenciaCierre).toLocaleString('es-CL')}</strong>
            </p>}
            <div className="modal-actions cash-opening-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setMostrarCierreTurno(false)} disabled={guardandoCierre}>Cancelar</button>
              <button type="button" className="btn btn-primary" onClick={confirmarCierreTurno} disabled={guardandoCierre}>
                {guardandoCierre ? 'Guardando cuadre…' : 'Confirmar cierre de turno'}
              </button>
            </div>
          </section>
        </div>
      )}

      {mostrarAutoconsumo && (
        <div className="modal-backdrop">
          <section className="modal-card autoconsumo-modal" role="dialog" aria-modal="true">
            <div className="modal-head"><h2>Registrar autoconsumo</h2><button className="icon-btn" onClick={() => setMostrarAutoconsumo(false)}>×</button></div>
            <p className="muted">Elige tus productos. Este registro no se suma a una venta de cliente.</p>
            <label className="autoconsumo-search">Buscar producto
              <input className="field" type="search" value={busquedaAutoconsumo} onChange={(evento) => setBusquedaAutoconsumo(evento.target.value)} placeholder="Nombre o código de barras" />
            </label>
            <div className="autoconsumo-products">
              {productosAutoconsumoVisibles.map((producto) => {
                const cantidadSeleccionada = autoconsumo.find((item) => (item.id && producto.id ? item.id === producto.id : item.nombre === producto.nombre))?.cantidad || 0;
                const stockDisponible = Math.max(0, Number(producto.stockActual) || 0);
                const sinStock = stockDisponible <= 0;
                const limiteSeleccionado = cantidadSeleccionada >= stockDisponible;
                const deshabilitado = sinStock || limiteSeleccionado;
                return <button
                  type="button"
                  className="product-button autoconsumo-product-button"
                  key={producto.id || producto.nombre}
                  onClick={() => agregarAutoconsumo(producto)}
                  disabled={deshabilitado}
                  title={deshabilitado ? `No se puede elegir ${producto.nombre}: ${sinStock ? 'sin stock' : 'ya seleccionaste todo el stock disponible'}.` : `Stock disponible: ${stockDisponible - cantidadSeleccionada}`}
                >
                  <span>{producto.nombre}</span>
                  <strong>${producto.precio.toLocaleString('es-CL')}</strong>
                  <small className="product-stock">{sinStock ? 'Sin stock' : `Stock disponible: ${stockDisponible - cantidadSeleccionada}`}</small>
                </button>;
              })}
              {productosAutoconsumoVisibles.length === 0 && <p className="muted autoconsumo-no-results">No se encontraron productos.</p>}
            </div>
            <div className="autoconsumo-selected">
              {autoconsumo.length === 0 ? <p className="muted">Sin productos seleccionados.</p> : autoconsumo.map((item) => <div key={item.id || item.nombre}><span>{item.nombre} ×{item.cantidad}</span><button type="button" className="btn btn-secondary btn-small" onClick={() => quitarAutoconsumo(item)}>Quitar uno</button></div>)}
              <strong>Total referencial: ${totalAutoconsumo.toLocaleString('es-CL')}</strong>
            </div>
            <div className="credential-rut-summary"><strong>Credencial virtual</strong><span>RUT: {trabajador?.rut || 'Sin RUT registrado'}</span></div>
            <div className="modal-actions"><button className="btn btn-secondary" onClick={() => setMostrarAutoconsumo(false)}>Cancelar</button><button className="btn btn-primary" onClick={registrarAutoconsumo}>Registrar consumo</button></div>
          </section>
        </div>
      )}

      {mostrarFirma && (
        <div className="modal-backdrop">
          <section className="modal-card" role="dialog" aria-modal="true">
            <h2>Firma digital diaria</h2><p className="muted">Resumen de hoy: {consumosPersonalesHoy.length} autoconsumo(s) por ${totalPersonalHoy.toLocaleString('es-CL')}. Revisa el detalle y confirma que corresponde a tus consumos.</p>
            <div className="autoconsumo-selected signature-consumption-summary">
              {consumosPersonalesHoy.length === 0 ? <p className="muted">No tienes consumos registrados hoy.</p> : consumosPersonalesHoy.map((registro) => <div className="signature-consumption-row" key={registro.id}><span><strong>{registro.localNombre || registro.local}</strong><small>{(registro.productos || []).map((producto) => `${producto.cantidad}× ${producto.nombre}`).join(', ')}</small></span><b>${Number(registro.total || 0).toLocaleString('es-CL')}</b></div>)}
              <strong>Total del resumen: ${totalPersonalHoy.toLocaleString('es-CL')}</strong>
            </div>
            <div className="signature-box">
              <div><strong>Dibuja tu firma</strong><button type="button" className="btn btn-secondary btn-small" onClick={limpiarFirma}>Limpiar</button></div>
              <canvas ref={firmaCanvasRef} width="480" height="180" onPointerDown={iniciarFirma} onPointerMove={dibujarFirma} onPointerUp={() => { dibujandoFirmaRef.current = false; }} onPointerLeave={() => { dibujandoFirmaRef.current = false; }} aria-label="Recuadro para firma digital" />
            </div>
            <label className="signature-check"><input type="checkbox" checked={aceptaFirma} onChange={(e) => setAceptaFirma(e.target.checked)} /> Confirmo que los consumos registrados corresponden a mí.</label>
            <div className="modal-actions"><button className="btn btn-secondary" onClick={() => setMostrarFirma(false)}>Cancelar</button><button className="btn btn-primary" onClick={firmarResumenDiario}>Firmar resumen</button></div>
          </section>
        </div>
      )}

      {productoGranel && (
        <div className="modal-backdrop" role="presentation" onClick={cerrarGranel}>
          <form
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="granel-titulo"
            onClick={(e) => e.stopPropagation()}
            onSubmit={confirmarGranel}
          >
            <div className="modal-head">
              <h2 id="granel-titulo">{lineaGranel ? 'Editar' : 'Agregar'} {productoGranel.nombre}</h2>
              <button type="button" className="icon-btn" onClick={cerrarGranel} aria-label="Cerrar">×</button>
            </div>
            <p className="muted">
              ${productoGranel.precio.toLocaleString('es-CL')} / {etiquetaGranel(baseGranel)} · Disponible: {formatearGranel(productoGranel.stockActual, baseGranel)}
            </p>
            <label className="cash-opening-field">
              Monto a comprar ($)
              <input
                className="field"
                type="number"
                min="1"
                step="1"
                autoFocus
                value={granelMonto}
                onChange={(e) => setGranelMonto(e.target.value)}
                placeholder="Ej.: 1500"
              />
            </label>
            {cantidadGranel > 0 && (
              <p>
                = <strong>{formatearGranel(cantidadGranel, baseGranel)}</strong> ({cantidadGranel.toLocaleString('es-CL')} {baseGranel})
                {cantidadGranel > productoGranel.stockActual && <small style={{ display: 'block', color: '#E24B4A' }}>Supera el stock disponible.</small>}
              </p>
            )}
            <div className="modal-actions">
              {lineaGranel && (
                <button type="button" className="btn btn-danger" onClick={quitarGranelDelCarrito}>Quitar del carrito</button>
              )}
              <button type="button" className="btn btn-secondary" onClick={cerrarGranel}>Cancelar</button>
              <button type="submit" className="btn btn-primary" disabled={!(Number(granelMonto) > 0)}>
                {lineaGranel ? 'Guardar cambios' : 'Agregar al carrito'}
              </button>
            </div>
          </form>
        </div>
      )}

      <section data-tour="caja-estado" className="cash-panel">
        <div>
          <p className="eyebrow">Caja</p>
          <h2>{cajaAbierta ? 'Caja abierta' : 'Caja cerrada'}</h2>
          {cajaAbierta ? (
            <p className="cash-opening-amount">
              Efectivo inicial: ${Number(cajaActual?.efectivoInicial || 0).toLocaleString('es-CL')}
            </p>
          ) : (
            <label className="cash-opening-field" htmlFor={`efectivo-inicial-${localId}`}>
              Efectivo disponible al iniciar el día
              <input
                id={`efectivo-inicial-${localId}`}
                className="field"
                type="number"
                min="0"
                step="100"
                value={efectivoInicial}
                onChange={(e) => setEfectivoInicial(e.target.value)}
                placeholder="Ej.: 20000"
              />
              <small>Ingresa el monto y luego presiona “Abrir caja”.</small>
            </label>
          )}
        </div>
        <button className={cajaAbierta ? 'btn btn-danger' : 'btn btn-primary'} onClick={cajaAbierta ? cerrarCaja : abrirCaja}>
          {cajaAbierta ? 'Cerrar caja' : 'Abrir caja'}
        </button>
      </section>

      <section data-tour="caja-autoconsumo" className="personal-consumption-panel">
        <div><p className="eyebrow">Consumo personal</p><h2>Autoconsumo del trabajador</h2><p className="muted">Tu credencial virtual corresponde a tu RUT. Firma tu resumen al terminar el turno.</p></div>
        <div className="personal-consumption-actions"><button className="btn btn-secondary" onClick={() => { setBusquedaAutoconsumo(''); setMostrarAutoconsumo(true); }}>Registrar autoconsumo</button><button className="btn btn-primary" onClick={() => setMostrarFirma(true)}>Firmar resumen diario</button></div>
      </section>

      <section className="pos-layout">
        <div data-tour="caja-productos" className="work-panel">
          <div className="pos-products-heading">
            <nav className="pos-product-tabs" aria-label="Secciones de productos">
              {seccionesProductos.map((seccion) => <button type="button" key={seccion.titulo} className={seccionProductoActiva === seccion.titulo ? 'active' : ''} aria-pressed={seccionProductoActiva === seccion.titulo} onClick={() => { setSeccionProductoActiva(seccion.titulo); setPaginaProductos(0); setCategoriaProductoActiva('Todas'); }}>{seccion.titulo}</button>)}
            </nav>
          </div>
          <div className="pos-product-browser">
            {(() => {
              const productosSeccion = seccionesProductos.find((seccion) => seccion.titulo === seccionProductoActiva)?.items || [];
              const categoriasDisponibles = [...new Set(productosSeccion.map((producto) => producto.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
              const productosPorPagina = 4;
              const consultaProducto = busquedaProducto.trim().toLocaleLowerCase('es');
              const productosFiltrados = productosSeccion.filter((producto) => {
                const coincideCategoria = categoriaProductoActiva === 'Todas' || producto.categoria === categoriaProductoActiva;
                const coincideNombre = !consultaProducto || String(producto.nombre || '').toLocaleLowerCase('es').includes(consultaProducto);
                return coincideCategoria && coincideNombre;
              });
              const paginas = Math.max(1, Math.ceil(productosFiltrados.length / productosPorPagina));
              const paginaActual = Math.min(paginaProductos, paginas - 1);
              return <>
            <div className="pos-product-filters">
              {categoriasDisponibles.length > 0 && <label className="pos-category-filter">Categoría
                <select className="field" value={categoriaProductoActiva} onChange={(event) => { setCategoriaProductoActiva(event.target.value); setPaginaProductos(0); }}>
                  <option value="Todas">Todas las categorías</option>
                  {categoriasDisponibles.map((categoria) => <option key={categoria} value={categoria}>{categoria}</option>)}
                </select>
              </label>}
              <label className="pos-name-filter">Buscar producto
                <input className="field" type="search" value={busquedaProducto} onChange={(event) => { setBusquedaProducto(event.target.value); setPaginaProductos(0); }} placeholder="Nombre del producto" />
              </label>
            </div>
            <div className="product-grid">
            {productosFiltrados.slice(paginaActual * productosPorPagina, paginaActual * productosPorPagina + productosPorPagina).map((producto) => {
              if (seccionProductoActiva === SECCION_RECETAS) {
                const receta = producto;
                const estado = estadoReceta(receta, catalogoLocal);
                const sinStock = estado.configurada && estado.preparables <= 0;
                return (
                  <button
                    className="product-button"
                    onClick={() => agregarReceta(receta)}
                    disabled={!cajaAbierta || sinStock}
                    key={receta.id}
                  >
                    {/* Espacio para la foto de la receta (se llena cuando exista imagenUrl) */}
                    <div style={{
                      width: '100%', aspectRatio: '4 / 3', borderRadius: 8, overflow: 'hidden',
                      background: 'rgba(127,127,127,0.12)', display: 'flex', alignItems: 'center',
                      justifyContent: 'center', fontSize: 28, marginBottom: 6,
                    }}>
                      {receta.imagenUrl
                        ? <img src={receta.imagenUrl} alt={receta.nombre} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        : <span aria-hidden="true">🍽️</span>}
                    </div>
                    <span>{receta.nombre}</span>
                    <strong>${receta.precio.toLocaleString('es-CL')}</strong>
                    <small className="product-stock">
                      {!estado.configurada
                        ? '⚠ Sin configurar'
                        : sinStock ? 'Sin stock' : `Se pueden preparar: ${estado.preparables}`}
                    </small>
                  </button>
                );
              }
              // Si el producto es g/ml el stock se guarda en g/ml, pero siempre se muestra en kg/lt.
              const base = unidadBaseDe(producto);
              const granel = base === 'g' || base === 'ml';
              const enCarrito = granel && carrito.some((item) => item.id === producto.id && item.esGranel);
              return (
                <button
                  className="product-button"
                  onClick={() => (granel ? abrirGranel(producto) : agregarProducto(producto))}
                  disabled={!cajaAbierta || producto.stockActual <= 0}
                  key={producto.id}
                >
                  <span>{producto.nombre}</span>
                  <strong>
                    ${producto.precio.toLocaleString('es-CL')}{granel ? ` / ${etiquetaGranel(base)}` : ''}
                  </strong>
                  <small className="product-stock">
                    {producto.stockActual <= 0
                      ? 'Sin stock'
                      : `Stock: ${granel ? formatearGranel(producto.stockActual, base) : producto.stockActual}${producto.stockActual <= producto.stockMinimo ? ' ⚠' : ''}`}
                  </small>
                  {enCarrito && <small>✓ En el carrito</small>}
                </button>
              );
            })}
            </div>
            {productosFiltrados.length > productosPorPagina && <nav className="pos-product-pagination" aria-label="Páginas de productos">
              <button type="button" onClick={() => setPaginaProductos((pagina) => Math.max(0, pagina - 1))} disabled={paginaProductos === 0} aria-label="Página anterior">←</button>
              <span>{paginaActual + 1} de {paginas}</span>
              <button type="button" onClick={() => setPaginaProductos((pagina) => Math.min(paginas - 1, pagina + 1))} disabled={paginaProductos >= paginas - 1} aria-label="Página siguiente">→</button>
            </nav>}
            </>;
            })()}
          </div>
          {(seccionActual?.items || []).length === 0 && <p className="muted">No hay productos en esta sección.</p>}
        </div>

        <aside className="work-panel">
          <div className="cart-head">
            <h2>Carrito</h2>
            <span>{carrito.reduce((cantidad, item) => cantidad + (item.cantidad || 1), 0)} productos</span>
          </div>

          <div data-tour="caja-carrito" className="cart-list">
            {carrito.length === 0 ? (
              <p className="muted">Aún no hay productos agregados.</p>
            ) : (
              carrito.map((item, index) => (
                <div className="cart-row" key={`${item.id}-${index}`}>
                  <div
                    className="cart-item-detail"
                    {...(item.esGranel ? {
                      role: 'button',
                      tabIndex: 0,
                      title: 'Editar monto',
                      style: { cursor: 'pointer' },
                      onClick: () => editarGranelDesdeCarrito(item),
                      onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); editarGranelDesdeCarrito(item); } },
                    } : {})}
                  >
                    <span className="cart-item-name">{item.nombre}</span>
                    <small className="cart-item-unit">
                      {item.esGranel
                        ? `$${item.precio.toLocaleString('es-CL')}/${etiquetaGranel(item.unidadBase)} × ${formatearGranel(item.cantidadBase, item.unidadBase)}`
                        : `$${item.precio.toLocaleString('es-CL')} c/u × ${item.cantidad || 1}`}
                    </small>
                    {item.esGranel && <small className="muted">Toca para editar el monto</small>}
                    {item.esReceta && item.ingredientesBase?.length > 0 && (
                      <>
                        {item.ingredientes.length > 0 && (
                          <div className="ingredient-list" aria-label={`Ingredientes de ${item.nombre}`}>
                            {item.ingredientes.map((ingrediente) => (
                              <button
                                type="button"
                                className="ingredient-chip"
                                key={ingrediente}
                                onClick={() => quitarIngrediente(index, ingrediente)}
                                title={item.cantidad > 1 ? `Quitar ${ingrediente} de una unidad` : `Quitar ${ingrediente}`}
                              >
                                {ingrediente} <span aria-hidden="true">×</span>
                              </button>
                            ))}
                          </div>
                        )}
                        {item.ingredientes.length === 0 && <small>Sin ingredientes seleccionados</small>}
                        {item.ingredientes.length < item.ingredientesBase.length && (
                          <small className="removed-ingredients">
                            Sin: {item.ingredientesBase.filter((ingrediente) => !item.ingredientes.includes(ingrediente)).join(', ')}
                          </small>
                        )}
                      </>
                    )}
                  </div>
                  <strong>${subtotalLinea(item).toLocaleString('es-CL')}</strong>
                  {!item.esGranel && (
                    <button className="btn btn-secondary btn-small" onClick={() => sumarUno(index)} title="Sumar uno">
                      +
                    </button>
                  )}
                  <button className="btn btn-danger btn-small" onClick={() => eliminarProducto(index)}>
                    {!item.esGranel && item.cantidad > 1 ? 'Quitar uno' : 'Eliminar'}
                  </button>
                </div>
              ))
            )}
          </div>

          <div data-tour="caja-total" className="cart-total">
            <span>Total</span>
            <strong>${total.toLocaleString('es-CL')}</strong>
          </div>

          <div data-tour="caja-pago" className="payment-panel">
            <label htmlFor={`metodo-pago-${localId}`}>Método de pago</label>
            <select
              id={`metodo-pago-${localId}`}
              className="field"
              value={metodoPago}
              onChange={(e) => {
                setMetodoPago(e.target.value);
                setMontoEfectivo('');
              }}
              disabled={!cajaAbierta}
            >
              {metodosPago.map((metodo) => (
                <option value={metodo} key={metodo}>{metodo}</option>
              ))}
            </select>

            {['Transferencia', 'Débito', 'Debito'].includes(metodoPago) && (
              <small className="payment-minimum-note">Mínimo $1.000</small>
            )}

            {metodoPago === 'Efectivo' && (
              <label className="cash-paid-field" htmlFor={`monto-efectivo-${localId}`}>
                Monto pagado
                <input
                  id={`monto-efectivo-${localId}`}
                  className="field"
                  type="number"
                  min={total}
                  value={montoEfectivo}
                  onChange={(e) => setMontoEfectivo(e.target.value)}
                  placeholder="Ingresa el monto recibido"
                  disabled={!cajaAbierta}
                />
                {montoPagado >= total && (
                  <small>Vuelto: ${vuelto.toLocaleString('es-CL')}</small>
                )}
              </label>
            )}

            <button className="btn btn-primary btn-full" onClick={registrarPago} disabled={!cajaAbierta || carrito.length === 0 || guardandoVenta || (['Transferencia', 'Débito', 'Debito'].includes(metodoPago) && total < 1000)}>
              {guardandoVenta ? 'Registrando...' : 'Registrar pago'}
            </button>
          </div>
        </aside>
      </section>
    </>
  );
}

export default PuntoVenta;