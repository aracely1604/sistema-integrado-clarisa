import React, { useEffect, useRef, useState } from 'react';
import { collection, deleteField, doc, onSnapshot, query, runTransaction, serverTimestamp } from 'firebase/firestore';
import { useNavigate } from 'react-router-dom';
import Reloj from './Reloj';
import { db } from '../firebase';
import { useAuth } from '../controllers/AuthContext';
import { cerrarSesion } from '../models/authModel';
import TourGuiado from '../components/TourGuiado';
import '../styles/views/cocinero.css';

const normalizar = (estado) => String(estado || 'recibido').toLowerCase().trim().replaceAll(' ', '_').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const modalidadPedido = (pedido) => {
  const valores = [pedido.modalidad, pedido.modalidadEntrega, pedido.tipoEntrega, pedido.entrega?.modalidad, pedido.entrega?.tipo, pedido.metodoEntrega, pedido.tipo].map(normalizar);
  return valores.some((valor) => ['presencial', 'local', 'pickup', 'takeaway'].includes(valor) || valor.includes('retiro') || valor.includes('presencial')) ? 'presencial' : 'delivery';
};
const recibidoPorCaja = (pedido) => pedido.cajaRecibido === true || (pedido.historialEstados || []).some((evento) => (
  normalizar(evento.estado) === 'recibido' && normalizar(evento.actorRol) === 'cajero'
));
const fechaISO = (valor) => valor?.toDate?.()?.toISOString?.() || (valor?.seconds ? new Date(valor.seconds * 1000).toISOString() : valor || new Date().toISOString());
const minutosEstimadosAleatorios = () => 15 + Math.floor(Math.random() * 16);
const fechaMilisegundos = (valor) => valor?.toMillis?.() || (valor?.seconds ? valor.seconds * 1000 : Number(valor) || 0);
const tiempoRestante = (valor, ahora) => {
  const restante = Math.max(0, fechaMilisegundos(valor) - ahora);
  const minutos = Math.floor(restante / 60000);
  const segundos = Math.floor((restante % 60000) / 1000);
  return `${String(minutos).padStart(2, '0')}:${String(segundos).padStart(2, '0')}`;
};

// Tour guiado del panel de cocina (HU-50). Los pasos cuyo elemento no exista se omiten
// (por ejemplo, el detalle de un pedido cuando no hay pedidos por preparar).
const PASOS_TOUR_COCINA = [
  { target: '[data-tour="coc-encabezado"]', content: 'Tu panel de preparación: aquí ves tu nombre y la hora actual, y puedes cerrar tu sesión.' },
  { target: '[data-tour="coc-pedidos"]', content: 'Pedidos online y presenciales recibidos por caja. Usa los filtros para cambiar entre ambas modalidades.' },
  { target: '[data-tour="coc-pedido"]', content: 'Cada tarjeta es un pedido: muestra su código, el nombre del cliente, su estado y los productos con sus cantidades.' },
  { target: '[data-tour="coc-acciones"]', content: 'Inicia la preparación desde la tarjeta. Verás una estimación entre 15 y 30 minutos y el pedido pasará automáticamente a listo para caja al terminar.' },
];

export default function Cocinero({ notify }) {
  const { usuario } = useAuth();
  const navigate = useNavigate();
  const [pedidos, setPedidos] = useState([]);
  const [filtroModalidad, setFiltroModalidad] = useState('delivery');
  const [ahora, setAhora] = useState(Date.now());
  const finalizandoRef = useRef(new Set());
  const inicializandoEstimacionRef = useRef(new Set());

  useEffect(() => onSnapshot(query(collection(db, 'pedidos')), (snapshot) => {
    setPedidos(snapshot.docs.map((item) => {
      const datos = item.data();
      return { ...datos, numeroPedido: datos.codigo || datos.codigoPedido || datos.numeroPedido || datos.id || item.id, id: item.id, firestoreId: item.id };
    })
      .filter((pedido) => {
        const estado = normalizar(pedido.estado || 'pendiente');
        const estadoRecibido = ['recibido', 'recibidos'].includes(estado);
        return estado.startsWith('pendient') || estado === 'nuevo'
          || ['preparando', 'en_preparacion', 'listo_cocina'].includes(estado)
          || estadoRecibido;
      })
      .sort((a, b) => (b.creadoEn?.toDate?.()?.getTime?.() || 0) - (a.creadoEn?.toDate?.()?.getTime?.() || 0)));
  }, (error) => { console.error(error); notify('No se pudieron cargar los pedidos de cocina.', 'error'); }), [notify]);

  const cambiarEstado = async (pedido, estado, forzarListo = false) => {
    try {
      const minutosEstimados = estado === 'preparando' ? minutosEstimadosAleatorios() : null;
      await runTransaction(db, async (transaccion) => {
        const referencia = doc(db, 'pedidos', pedido.firestoreId || pedido.id);
        const captura = await transaccion.get(referencia);
        if (!captura.exists()) throw new Error('El pedido ya no existe.');
        const actual = captura.data();
        const estadoActual = normalizar(actual.estado || 'pendiente');
        const estadosPermitidos = estado === 'preparando'
          ? (recibidoPorCaja(actual) ? ['recibido', 'recibidos'] : [])
          : ['preparando', 'en_preparacion'];
        if (!estadosPermitidos.includes(estadoActual)) {
          throw new Error('El pedido cambió de estado. Actualiza la lista antes de continuar.');
        }
        if (estado === 'listo_cocina' && !forzarListo && fechaMilisegundos(actual.listoEstimadoEn) > Date.now()) {
          throw new Error('La preparación aún está dentro del tiempo estimado.');
        }
        const eventos = Array.isArray(actual.historialEstados) ? actual.historialEstados : [];
        const inicial = eventos.length ? [] : [{
          estado: actual.estado || 'pendiente',
          fecha: fechaISO(actual.creadoEn || actual.createdAt || actual.fecha),
          actorNombre: 'Sistema',
          actorRol: 'sistema',
        }];
        transaccion.update(referencia, {
          estado,
          actualizadoEn: serverTimestamp(),
          ...(estado === 'preparando' ? {
            preparacionIniciadaEn: serverTimestamp(),
            tiempoEstimadoMinutos: minutosEstimados,
            listoEstimadoEn: Date.now() + minutosEstimados * 60 * 1000,
          } : {
            preparacionIniciadaEn: deleteField(),
            tiempoEstimadoMinutos: deleteField(),
            listoEstimadoEn: deleteField(),
          }),
          historialEstados: [...eventos, ...inicial, {
            estado,
            fecha: new Date().toISOString(),
            actorNombre: [usuario?.nombre, usuario?.apellido].filter(Boolean).join(' ') || usuario?.user || usuario?.email || 'Cocinero',
            actorRol: 'cocinero',
          }],
        });
      });
      setPedidos((actuales) => actuales.map((item) => item.id === pedido.id ? { ...item, estado } : item));
      notify(estado === 'preparando'
        ? `Preparación iniciada. Tiempo estimado: ${minutosEstimados} minutos.`
        : 'Preparación terminada.', 'success');
      return true;
    } catch (error) {
      console.error(error); notify(error.message || 'No se pudo actualizar el pedido.', 'error');
      return false;
    }
  };

  useEffect(() => {
    pedidos.forEach((pedido) => {
      if (!['preparando', 'en_preparacion'].includes(normalizar(pedido.estado))
        || pedido.listoEstimadoEn
        || inicializandoEstimacionRef.current.has(pedido.id)) return;

      inicializandoEstimacionRef.current.add(pedido.id);
      const minutosEstimados = minutosEstimadosAleatorios();
      runTransaction(db, async (transaccion) => {
        const referencia = doc(db, 'pedidos', pedido.firestoreId || pedido.id);
        const captura = await transaccion.get(referencia);
        if (!captura.exists()) throw new Error('El pedido ya no existe en Firestore.');
        const actual = captura.data();
        if (!['preparando', 'en_preparacion'].includes(normalizar(actual.estado)) || actual.listoEstimadoEn) return;
        transaccion.update(referencia, {
          preparacionIniciadaEn: actual.preparacionIniciadaEn || serverTimestamp(),
          tiempoEstimadoMinutos: minutosEstimados,
          listoEstimadoEn: Date.now() + minutosEstimados * 60 * 1000,
        });
      }).catch((error) => {
        console.error('No se pudo inicializar el tiempo estimado:', error);
        notify(error.message || 'No se pudo iniciar el tiempo estimado de cocina.', 'error');
      }).finally(() => inicializandoEstimacionRef.current.delete(pedido.id));
    });
  }, [pedidos, notify]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      const instante = Date.now();
      setAhora(instante);
      pedidos.forEach((pedido) => {
        if (!['preparando', 'en_preparacion'].includes(normalizar(pedido.estado))) return;
        const fin = fechaMilisegundos(pedido.listoEstimadoEn);
        if (!fin || fin > instante || finalizandoRef.current.has(pedido.id)) return;
        finalizandoRef.current.add(pedido.id);
        cambiarEstado(pedido, 'listo_cocina').finally(() => finalizandoRef.current.delete(pedido.id));
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [pedidos]);

  const pedidosFiltrados = pedidos.filter((pedido) => modalidadPedido(pedido) === filtroModalidad);
  const pedidosOnline = pedidos.filter((pedido) => modalidadPedido(pedido) === 'delivery').length;
  const pedidosPresenciales = pedidos.length - pedidosOnline;

  const obtenerNombreCliente = (pedido) => {
    const cliente = pedido.cliente && typeof pedido.cliente === 'object' ? pedido.cliente : {};
    const entrega = pedido.entrega || {};
    return [entrega.nombre || entrega.nombres || cliente.nombre || cliente.nombres || pedido.nombre || pedido.nombres,
      entrega.apellido || entrega.apellidos || cliente.apellido || cliente.apellidos || pedido.apellido || pedido.apellidos]
      .filter(Boolean).join(' ').trim();
  };

  if (!usuario) return null;
  return <main className="dashboard-page">
    <header data-tour="coc-encabezado" className="dashboard-topbar"><div><p className="eyebrow">Cocinero: {usuario.nombre || usuario.user || usuario.email}</p><h1>Panel de preparación</h1><Reloj /></div><button className="btn btn-danger" onClick={() => cerrarSesion(navigate)}>Cerrar sesión</button></header>
    <p className="muted cook-preparation-note" role="status" aria-live="polite">Al iniciar la preparación, el sistema estima entre 15 y 30 minutos y luego deja el pedido listo para que caja continúe con el proceso.</p>
    <nav className="cook-order-filters" aria-label="Filtrar pedidos por modalidad">
      <button type="button" className={filtroModalidad === 'delivery' ? 'active' : ''} onClick={() => setFiltroModalidad('delivery')}>Pedido online · Delivery <span>{pedidosOnline}</span></button>
      <button type="button" className={filtroModalidad === 'presencial' ? 'active' : ''} onClick={() => setFiltroModalidad('presencial')}>Pedido presencial <span>{pedidosPresenciales}</span></button>
    </nav>
    <section data-tour="coc-pedidos" className="cook-order-grid">{pedidosFiltrados.map((pedido) => {
      const estado = normalizar(pedido.estado || 'pendiente');
      const productos = pedido.productos || pedido.items || [];
      const codigo = pedido.codigo || pedido.codigoPedido || pedido.numeroPedido || pedido.id.slice(-6).toUpperCase();
      const nombreCliente = obtenerNombreCliente(pedido);
      const datosCliente = pedido.cliente && typeof pedido.cliente === 'object' ? pedido.cliente : {};
      const telefonoCliente = pedido.entrega?.telefono || datosCliente.telefono || pedido.telefono || '';
      const etiquetaPedido = modalidadPedido(pedido) === 'presencial' ? 'Pedido presencial' : 'Pedido online';
      const esperandoRecepcionCaja = estado.startsWith('pendient') || estado === 'nuevo'
        || (['recibido', 'recibidos'].includes(estado) && !recibidoPorCaja(pedido));
      return <article data-tour="coc-pedido" className="work-panel cook-order-card" key={pedido.id}>
        <div className="cook-order-head"><div><span className="delivery-order-code">#{codigo}</span><span className="cook-order-type">{etiquetaPedido}</span><h2>{nombreCliente || etiquetaPedido}</h2>{telefonoCliente && <small className="muted">Teléfono: {telefonoCliente}</small>}</div><span className="cook-state">{esperandoRecepcionCaja ? 'Esperando caja' : pedido.estado || 'Recibido'}</span></div>
        <ul>{productos.map((p, i) => <li key={p.id || `${p.nombre}-${i}`}><strong>{p.cantidad || 1}×</strong> {p.nombre || p.producto}</li>)}</ul>
        <div data-tour="coc-acciones" className="cook-order-actions">
          {['recibido', 'recibidos'].includes(estado) && recibidoPorCaja(pedido) && <button className="btn btn-primary" onClick={() => cambiarEstado(pedido, 'preparando')}>Iniciar preparación</button>}
          {esperandoRecepcionCaja && <span className="muted">Esperando que caja reciba el pedido</span>}
          {['preparando', 'en_preparacion'].includes(estado) && <><span className="muted">Tiempo estimado restante: {pedido.listoEstimadoEn ? tiempoRestante(pedido.listoEstimadoEn, ahora) : 'Asignando estimación…'}</span><button className="btn btn-secondary" onClick={() => cambiarEstado(pedido, 'listo_cocina', true)}>Marcar listo ahora</button></>}
          {estado === 'listo_cocina' && <span className="muted">{modalidadPedido(pedido) === 'presencial' ? 'Preparación terminada · lista para retiro en caja' : 'Preparación terminada · esperando confirmación de caja'}</span>}
        </div>
      </article>;
    })}{pedidosFiltrados.length === 0 && <p className="muted">No hay {filtroModalidad === 'presencial' ? 'pedidos presenciales' : 'pedidos online'} recibidos por caja para preparar.</p>}</section>
    <TourGuiado steps={PASOS_TOUR_COCINA} />
  </main>;
}
