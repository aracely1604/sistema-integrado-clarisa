import React, { useEffect, useMemo, useRef, useState } from 'react';
import { collection, onSnapshot, query, doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../controllers/AuthContext';
import { suscribirCompartido } from '../controllers/SuscripcionesCompartidas';
import { prepararDescuentoPedido, aplicarDescuentoPedido, guardarVentaPedido, describirFaltantes } from '../controllers/PedidoWebControl';
import '../styles/views/monitor-pedidos-web.css';

const normalizar = (valor) => String(valor || '').trim().toLowerCase().replaceAll(' ', '_').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const modalidadPedido = (pedido) => {
  const valores = [pedido.modalidad, pedido.modalidadEntrega, pedido.tipoEntrega, pedido.entrega?.modalidad, pedido.entrega?.tipo, pedido.metodoEntrega, pedido.tipo].map(normalizar);
  return valores.some((valor) => ['presencial', 'local', 'pickup', 'takeaway'].includes(valor) || valor.includes('retiro') || valor.includes('presencial'))
    ? 'presencial'
    : 'delivery';
};
const normalizarEstado = (pedido) => normalizar(pedido.estado || 'pendiente');
const cajaYaRecibio = (pedido) => pedido.cajaRecibido === true || (pedido.historialEstados || []).some((evento) => (
  normalizar(evento.estado) === 'recibido' && normalizar(evento.actorRol) === 'cajero'
));
const codigoRetiroPedido = (pedido) => String(
  pedido.codigoRetiro || pedido.codigoFinal || pedido.codigoVerificacion || pedido.codigoConfirmacion
  || pedido.codigoEntrega || '',
).trim();
function obtenerDireccionPedido(pedido, ...clientes) {
  const origenes = [pedido, ...clientes, pedido?.entrega, pedido?.datosEntrega, pedido?.ubicacion, pedido?.cliente]
    .filter((valor) => valor && typeof valor === 'object' && !Array.isArray(valor));
  const registros = [...origenes, ...origenes.flatMap((origen) => [
    origen.direccion, origen.direccionSeleccionada, origen.direccionPrincipal,
    ...(Array.isArray(origen.direcciones) ? origen.direcciones : []),
    ...(Array.isArray(origen.addresses) ? origen.addresses : []),
  ]).filter((valor) => valor && typeof valor === 'object' && !Array.isArray(valor))];
  const etiquetas = new Set(['casa', 'hogar', 'home', 'trabajo', 'work', 'oficina', 'local']);
  const esDireccion = (valor) => typeof valor === 'string' && valor.trim() && !etiquetas.has(valor.trim().toLocaleLowerCase('es-CL'));
  const camposCompletos = ['direccionCompleta', 'direccionEntrega', 'direccionEnvio', 'direccionDespacho', 'direccionCliente', 'direccionReal', 'direccionDetallada', 'direccionTexto', 'direccionFormateada', 'direccionSeleccionada', 'fullAddress', 'formattedAddress', 'formatted_address', 'addressLine', 'streetAddress', 'addressText', 'selectedAddress'];

  for (const registro of registros) {
    for (const campo of camposCompletos) {
      if (esDireccion(registro[campo])) return registro[campo].trim();
    }
  }
  for (const registro of registros) {
    for (const campo of ['direccion', 'domicilio', 'address', 'texto', 'ubicacionTexto']) {
      if (esDireccion(registro[campo])) return registro[campo].trim();
    }
  }
  for (const registro of registros) {
    const partes = [
      registro.calle || registro.street || registro.streetName,
      registro.numero || registro.numeroCasa || registro.number || registro.streetNumber,
      registro.depto || registro.departamento || registro.apartment,
      registro.block || registro.villa || registro.poblacion || registro.neighborhood,
      registro.comuna || registro.commune || registro.ciudad || registro.city,
      registro.region,
      registro.referencia || registro.complemento || registro.reference,
    ].filter((parte) => typeof parte === 'string' || typeof parte === 'number').map(String).map((parte) => parte.trim()).filter(Boolean);
    if (partes.length) return [...new Set(partes)].join(', ');
  }
  return 'Dirección no registrada';
}
const estadoGrupo = (pedido) => {
  const estado = normalizarEstado(pedido);
  if (['entregado', 'finalizado', 'finalizada', 'completado', 'completada', 'retirado'].includes(estado)) return 'entregado';
  if (['preparando', 'en_preparacion', 'en_preparación', 'listo_cocina'].includes(estado)) return 'preparando';
  if (['en_camino', 'listo', 'listo_despacho', 'listo_para_despacho', 'listo_para_retiro'].includes(estado)) return 'en_camino';
  if (estado.startsWith('recib')) return cajaYaRecibio(pedido) ? 'recibido' : 'pendiente';
  if (estado.startsWith('pendient') || estado === 'nuevo' || !estado) return 'pendiente';
  return 'pendiente';
};
const estaPendienteDeRecepcion = (pedido) => estadoGrupo(pedido) === 'pendiente';
const formatearFechaHora = (valor) => {
  const fecha = valor?.toDate?.() || (valor?.seconds ? new Date(valor.seconds * 1000) : new Date(valor || 0));
  return Number.isNaN(fecha.getTime()) || fecha.getTime() === 0 ? 'Hora no registrada' : fecha.toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' });
};
const fechaISO = (valor) => valor?.toDate?.()?.toISOString?.() || (valor?.seconds ? new Date(valor.seconds * 1000).toISOString() : valor || new Date().toISOString());

export default function MonitorPedidosWeb({ setMostrarMonitor, notify = () => {}, modoHistorialInicial = false }) {
  const { usuario: cajero } = useAuth();
  const notificarRef = useRef(notify);
  notificarRef.current = notify;
  const [pedidos, setPedidos] = useState([]);
  const [clientesMap, setClientesMap] = useState({});
  // Caja abre directamente en la bandeja que requiere acción.
  const [filtro, setFiltro] = useState('pendiente');
  const [modalidad, setModalidad] = useState('todas');
  const [pedidoSeleccionado, setPedidoSeleccionado] = useState('');
  const [codigosRetiro, setCodigosRetiro] = useState({});
  const [retirosAbiertos, setRetirosAbiertos] = useState({});
  const [actualizandoId, setActualizandoId] = useState('');
  const [modoHistorial, setModoHistorial] = useState(modoHistorialInicial);

  useEffect(() => {
    const cancelarClientes = suscribirCompartido('clientesWeb', (emitir, fallar) => (
      onSnapshot(query(collection(db, 'clientes')), (snapshot) => {
        emitir(Object.fromEntries(snapshot.docs.map((item) => [item.id, item.data()])));
      }, fallar)
    ), setClientesMap, undefined, (error) => console.error('No se pudieron cargar los clientes:', error));
    const cancelarPedidos = suscribirCompartido('pedidosWeb', (emitir, fallar) => (
      onSnapshot(query(collection(db, 'pedidos')), (snapshot) => {
        emitir(snapshot.docs.map((item) => {
          const datos = item.data();
          return { ...datos, numeroPedido: datos.codigo || datos.codigoPedido || datos.numeroPedido || datos.id || item.id, id: item.id, firestoreId: item.id };
        }));
      }, fallar)
    ), setPedidos, undefined, (error) => {
      console.error('No se pudieron cargar pedidos online:', error);
      notificarRef.current('No se pudieron cargar los pedidos online.', 'error');
    });
    return () => { cancelarClientes(); cancelarPedidos(); };
  }, []);

  const obtenerNombreCliente = (pedido) => {
    const clienteDirecto = pedido.cliente && typeof pedido.cliente === 'object'
      ? pedido.cliente
      : pedido.entrega || pedido.datosCliente || pedido.usuario || {};
    const clienteRef = pedido.clienteId || pedido.uid || pedido.idUsuario || pedido.usuarioId
      || clienteDirecto.uid || clienteDirecto.id || (typeof pedido.cliente === 'string' ? pedido.cliente : '');
    const cliente = { ...(clientesMap[clienteRef] || {}), ...clienteDirecto };
    const directo = [cliente.nombre || cliente.nombres || pedido.nombre || pedido.nombres, cliente.apellido || cliente.apellidos || pedido.apellido || pedido.apellidos].filter(Boolean).join(' ').trim();
    if (directo) return cliente.nombreCompleto || cliente.nombreCliente || pedido.nombreCliente || pedido.clienteNombre || directo;
    const nombreGuardado = pedido.nombreCliente || pedido.clienteNombre || pedido.nombreCompleto;
    if (nombreGuardado) return nombreGuardado;
    const ref = pedido.clienteId || pedido.uid || pedido.idUsuario;
    const datos = clientesMap[ref];
    return datos ? [datos.nombre || datos.nombres, datos.apellido || datos.apellidos].filter(Boolean).join(' ') : (typeof pedido.cliente === 'string' ? pedido.cliente : 'Cliente');
  };

  const pedidosFiltrados = useMemo(() => {
    const ordenados = pedidos.filter((pedido) => (
    (modoHistorial ? estadoGrupo(pedido) === 'entregado' : filtro === 'todos' || estadoGrupo(pedido) === filtro)
    && (modoHistorial || modalidad === 'todas' || modalidadPedido(pedido) === modalidad)
  )).sort((a, b) => {
    const fecha = (valor) => valor?.toDate?.()?.getTime?.() || new Date(valor || 0).getTime() || 0;
    return fecha(b.creadoEn || b.createdAt || b.fecha) - fecha(a.creadoEn || a.createdAt || a.fecha);
  });
    if (modoHistorial) return ordenados.filter((pedido) => estadoGrupo(pedido) === 'entregado').slice(4);
    if (filtro === 'todos') {
      let completados = 0;
      return ordenados.filter((pedido) => estadoGrupo(pedido) !== 'entregado' || completados++ < 4);
    }
    return ordenados;
  }, [pedidos, filtro, modalidad, modoHistorial]);

  const cantidadPendientes = pedidos.filter(estaPendienteDeRecepcion).length;
  const actualizarEstado = async (pedido, nuevoEstado, codigoRetiro = '', aceptarFaltantes = false) => {
    try {
      const actorNombre = [cajero?.nombre, cajero?.apellido].filter(Boolean).join(' ') || cajero?.user || cajero?.email || 'Cajero';
      setActualizandoId(pedido.id);
      let sinDescuento = [];
      let venta = null;
      await runTransaction(db, async (transaccion) => {
        const referencia = doc(db, 'pedidos', pedido.firestoreId || pedido.id);
        const captura = await transaccion.get(referencia);
        if (!captura.exists()) throw new Error('El pedido ya no existe.');
        const actual = captura.data();
        const estadoActual = normalizar(actual.estado || 'pendiente');
        const yaRecibidoPorCaja = actual.cajaRecibido === true || (actual.historialEstados || []).some((evento) => (
          normalizar(evento.estado) === 'recibido' && normalizar(evento.actorRol) === 'cajero'
        ));
        const puedeRecibirCaja = estadoActual.startsWith('pendient') || estadoActual === 'nuevo' || !actual.estado
          || (estadoActual.startsWith('recib') && !yaRecibidoPorCaja);
        if (nuevoEstado === 'recibido' && !puedeRecibirCaja) {
          throw new Error('Este pedido ya fue recibido o cambió de estado. Actualiza la lista.');
        }
        if (normalizar(nuevoEstado) === 'listo_despacho' && estadoActual !== 'listo_cocina') {
          throw new Error('El pedido debe estar terminado en cocina antes de que caja confirme el despacho.');
        }
        if (normalizar(nuevoEstado) === 'retirado') {
          const codigoEsperado = codigoRetiroPedido(actual);
          if (modalidadPedido(actual) !== 'presencial') throw new Error('Este pedido no es para retiro presencial.');
          if (estadoActual !== 'listo_cocina' && estadoActual !== 'listo_para_retiro') throw new Error('Cocina debe terminar el pedido antes de confirmar el retiro.');
          if (!codigoEsperado || String(codigoRetiro).trim() !== codigoEsperado) throw new Error('El código de retiro no coincide con el código del cliente.');
        }
        // Al recibir el pedido se descuenta el stock. Todas las lecturas van antes de escribir.
        let descuentos = [];
        if (nuevoEstado === 'recibido') {
          const plan = await prepararDescuentoPedido(transaccion, actual);
          if (plan.faltantes.length && !aceptarFaltantes) {
            const faltaStock = new Error('Stock insuficiente.');
            faltaStock.faltantes = plan.faltantes;
            throw faltaStock;
          }
          descuentos = plan.descuentos;
          sinDescuento = plan.sinDescuento;
        }
        const eventos = Array.isArray(actual.historialEstados) ? actual.historialEstados : [];
        const inicial = eventos.length ? [] : [{
          estado: actual.estado || 'pendiente',
          fecha: fechaISO(actual.creadoEn || actual.createdAt || actual.fecha),
          actorNombre: 'Sistema',
          actorRol: 'sistema',
        }];
        const stockDescontado = aplicarDescuentoPedido(transaccion, descuentos);
        if (nuevoEstado === 'recibido') venta = guardarVentaPedido(transaccion, referencia.id, actual, cajero);
        transaccion.update(referencia, {
          estado: nuevoEstado,
          actualizadoEn: serverTimestamp(),
          ...(nuevoEstado === 'recibido' ? {
            cajaRecibido: true,
            cajaRecibidoEn: serverTimestamp(),
            cajaRecibidoPor: actorNombre,
          } : {}),
          ...(nuevoEstado === 'retirado' ? { retiradoEn: serverTimestamp(), retiradoPor: actorNombre } : {}),
          historialEstados: [...eventos, ...inicial, { estado: nuevoEstado, fecha: new Date().toISOString(), actorNombre, actorRol: 'cajero', ...(stockDescontado.length ? { stockDescontado } : {}) }],
        });
      });
      if (nuevoEstado === 'retirado') {
        setCodigosRetiro((actuales) => ({ ...actuales, [pedido.id]: '' }));
        setRetirosAbiertos((actuales) => ({ ...actuales, [pedido.id]: false }));
      }
      notify(nuevoEstado === 'recibido' ? `Pedido recibido por caja y enviado a cocina. Venta registrada por $${venta.total.toLocaleString('es-CL')}.${venta.cajaId ? '' : ' Tu caja está cerrada: la venta no se sumó a ninguna caja.'}${sinDescuento.length ? ` No se descontó stock de: ${sinDescuento.join(', ')}.` : ''}` : nuevoEstado === 'retirado' ? 'Retiro presencial confirmado con el código del cliente.' : `Pedido actualizado: ${nuevoEstado.replaceAll('_', ' ')}.`, 'success');
    } catch (error) {
      if (error.faltantes) {
        notify(`No alcanza el stock de ${describirFaltantes(error.faltantes)}. ¿Recibir el pedido igual? Ese stock quedará en 0.`, 'aviso', {
          onAceptar: () => actualizarEstado(pedido, nuevoEstado, codigoRetiro, true),
        });
        return;
      }
      console.error('Error al actualizar estado:', error);
      notify(error.message || 'No se pudo actualizar el estado del pedido.', 'error');
    } finally {
      setActualizandoId('');
    }
  };

  const pestañas = [
    ['todos', 'Todos'], ['pendiente', 'Pendientes por recibir'], ['recibido', 'Recibidos'], ['preparando', 'Preparando'],
    ['en_camino', 'En camino'], ['entregado', 'Finalizados'],
  ];

  return (
    <section className="online-orders">
      <header className="online-orders-head">
        <div><p className="eyebrow">Pedidos web</p><h2>{modoHistorial ? 'Historial de pedidos' : 'Gestión de pedidos'}</h2><p className="muted">Actualización en tiempo real · {cantidadPendientes} pendientes</p></div>
        <div className="online-orders-return">
          <button className="btn btn-secondary" onClick={() => setMostrarMonitor(false)}>Volver a la caja</button>
          {!modoHistorial ? <div className="online-pending-count" role="status" aria-live="polite">
            <strong>Pedidos Pendientes:</strong><span>{cantidadPendientes}</span>
          </div> : <div className="online-pending-count" role="status"><strong>Pedidos anteriores:</strong><span>{pedidosFiltrados.length}</span></div>}
        </div>
      </header>
      {!modoHistorial && <nav className="online-order-tabs" aria-label="Filtrar por estado">
        {pestañas.map(([id, label]) => <button key={id} type="button" className={!modoHistorial && filtro === id ? 'active' : ''} onClick={() => { setModoHistorial(false); setFiltro(id); }}>{label}<span>{id === 'todos' ? pedidos.length : pedidos.filter((p) => estadoGrupo(p) === id).length}</span></button>)}
      </nav>}
      {!modoHistorial && <div className="online-order-filters" role="group" aria-label="Modalidad de entrega">
        <strong>Entrega</strong>
        {[['todas', 'Todas'], ['presencial', 'Presencial / retiro'], ['delivery', 'Delivery']].map(([id, label]) => <button key={id} className={modalidad === id ? 'active' : ''} onClick={() => setModalidad(id)}>{label}</button>)}
      </div>}
      {pedidosFiltrados.length ? <div className="online-order-grid">
        {pedidosFiltrados.map((pedido) => {
          const grupo = estadoGrupo(pedido);
          const elegido = pedidoSeleccionado === pedido.id;
          const codigo = pedido.codigo || pedido.codigoPedido || pedido.numeroPedido || pedido.id.slice(-6).toUpperCase();
          const productos = pedido.productos || pedido.items || [];
          const entrega = pedido.cliente && typeof pedido.cliente === 'object'
            ? pedido.cliente
            : pedido.entrega || pedido.datosCliente || pedido.usuario || {};
          const idCliente = pedido.clienteId || pedido.uid || pedido.idUsuario || pedido.usuarioId || entrega.uid || entrega.id || (typeof pedido.cliente === 'string' ? pedido.cliente : '');
          const perfilCliente = clientesMap[idCliente] || {};
          const datosCliente = { ...perfilCliente, ...entrega };
          const telefonoCliente = datosCliente.telefono || pedido.telefono || '';
          const repartidor = pedido.repartidorNombre || pedido.repartidor?.nombre || pedido.repartidor?.user || '';
          const vehiculo = pedido.repartidorAuto || pedido.vehiculoRepartidor || {};
          const historialPedido = Array.isArray(pedido.historialEstados) && pedido.historialEstados.length
            ? pedido.historialEstados
            : [
                { estado: 'recibido', fecha: pedido.creadoEn || pedido.createdAt || pedido.fecha, actorNombre: 'Sistema', actorRol: 'sistema' },
                ...(pedido.actualizadoEn ? [{ estado: pedido.estado || 'recibido', fecha: pedido.actualizadoEn, actorNombre: repartidor || 'Sistema', actorRol: repartidor ? 'delivery' : 'sistema' }] : []),
              ];
          return <article className={`online-order-card ${elegido ? 'selected' : ''}`} key={pedido.id}>
            <div className="online-order-card-top"><span className="online-order-code">#{codigo}</span><span className={`online-order-status ${grupo === 'pendiente' ? 'status-pendiente' : `status-${grupo}`}`}>{grupo === 'pendiente' ? 'Pendiente por recibir' : grupo === 'recibido' ? 'Recibido por caja' : pedido.estado || 'Pendiente'}</span></div>
            <h3>{obtenerNombreCliente(pedido)}</h3>
            <p className="online-order-meta">{modalidadPedido(pedido) === 'presencial' ? 'Pedido presencial / retiro en el local' : 'Delivery'} · {productos.length} producto(s)</p>
            {telefonoCliente && <p className="online-order-meta"><strong>Teléfono:</strong> {telefonoCliente}</p>}
            {modalidadPedido(pedido) === 'delivery' && <p className="online-order-driver"><strong>Repartidor:</strong> {repartidor || 'Aún no asignado'}</p>}
            <strong className="online-order-total">${Number(pedido.total || pedido.montoTotal || 0).toLocaleString('es-CL')}</strong>
            <div className="online-order-actions">
              <button className="btn btn-secondary" onClick={() => setPedidoSeleccionado(elegido ? '' : pedido.id)}>{elegido ? 'Ocultar detalle' : 'Ver detalle'}</button>
              {estaPendienteDeRecepcion(pedido) && <button className="btn btn-primary" disabled={actualizandoId === pedido.id} onClick={() => actualizarEstado(pedido, 'recibido')}>Recibir pedido</button>}
              {grupo === 'recibido' && <button className="btn btn-primary" disabled={actualizandoId === pedido.id} onClick={() => actualizarEstado(pedido, 'preparando')}>Preparar</button>}
              {normalizar(pedido.estado) === 'listo_cocina' && (modalidadPedido(pedido) === 'presencial' ? <>
                {!retirosAbiertos[pedido.id] ? <button className="btn btn-primary" disabled={actualizandoId === pedido.id} onClick={() => setRetirosAbiertos((actuales) => ({ ...actuales, [pedido.id]: true }))}>Retiro</button> : <>
                  <input className="field pickup-code-field" type="text" inputMode="numeric" pattern="[0-9]*" maxLength="4" placeholder="Código de retiro" value={codigosRetiro[pedido.id] || ''} onChange={(evento) => setCodigosRetiro((actuales) => ({ ...actuales, [pedido.id]: evento.target.value.replace(/\D/g, '').slice(0, 4) }))} />
                  <button className="btn btn-primary" disabled={actualizandoId === pedido.id} onClick={() => actualizarEstado(pedido, 'retirado', codigosRetiro[pedido.id] || '')}>Confirmar retiro con código</button>
                </>}
              </> : <button className="btn btn-primary" disabled={actualizandoId === pedido.id} onClick={() => actualizarEstado(pedido, 'listo_despacho')}>Confirmar listo para despacho</button>)}
            </div>
            {elegido && <section className="online-order-detail"><h4>Detalle del pedido</h4>
              <p><strong>Código:</strong> {codigo}</p><p><strong>Modalidad:</strong> {modalidadPedido(pedido) === 'presencial' ? 'Pedido presencial / retiro en el local' : 'Delivery'}</p>
              {modalidadPedido(pedido) !== 'presencial' && <p><strong>Dirección:</strong> {obtenerDireccionPedido(pedido, entrega, perfilCliente)}</p>}
              <p><strong>Teléfono:</strong> {telefonoCliente || 'No registrado'}</p>
              {modalidadPedido(pedido) === 'delivery' && <div className="online-order-driver-detail"><h4>Repartidor asignado</h4><p><strong>Nombre:</strong> {repartidor || 'Aún no asignado'}</p><p><strong>Vehículo:</strong> {[vehiculo.marca || vehiculo.marcaAuto, vehiculo.color, vehiculo.patente].filter(Boolean).join(' · ') || 'Sin datos registrados'}</p></div>}
              <h4>Productos</h4><ul>{productos.map((producto, index) => <li key={producto.id || `${producto.nombre}-${index}`}><span>{producto.cantidad || 1} × {producto.nombre || producto.producto}<small className="online-order-unit-price">Precio unitario: ${Number(producto.precioUnitario ?? producto.precio ?? 0).toLocaleString('es-CL')}</small></span><strong>${(Number(producto.precioUnitario ?? producto.precio ?? 0) * Number(producto.cantidad || 1)).toLocaleString('es-CL')}</strong></li>)}</ul>
              <p className="online-detail-total"><strong>Total</strong><strong>${Number(pedido.total || pedido.montoTotal || 0).toLocaleString('es-CL')}</strong></p>
              <div className="online-order-history"><h4>Historial del pedido</h4><ol>{historialPedido.map((evento, index) => <li key={`${evento.estado}-${evento.fecha || index}`}><strong>{String(evento.estado || 'estado actualizado').replaceAll('_', ' ')}</strong><span>{evento.actorNombre || evento.actorRol || 'Sistema'} · {formatearFechaHora(evento.fecha || evento.createdAt)}</span></li>)}</ol></div>
            </section>}
          </article>;
        })}
      </div> : <div className="online-orders-empty"><strong>{modoHistorial ? 'No hay pedidos anteriores en el historial' : filtro === 'pendiente' ? 'No hay pedidos pendientes por recibir' : 'No hay pedidos para mostrar'}</strong><p>{modoHistorial ? 'Los cuatro pedidos finalizados más recientes se muestran en “Todos”; aquí aparecen los anteriores.' : filtro === 'pendiente' ? 'Los pedidos nuevos aparecerán aquí para que caja los reciba y los envíe a cocina.' : 'Prueba con otro estado o modalidad de entrega.'}</p></div>}
    </section>
  );
}

export function MonitorPedidosWebLegacy({ setMostrarMonitor }) {
  const [pedidos, setPedidos] = useState([]);
  const [clientesMap, setClientesMap] = useState({});
  const [filtro, setFiltro] = useState('todos');
  const [pedidoSeleccionado, setPedidoSeleccionado] = useState(null);

  const estados = ['Recibido', 'Preparando', 'Listo para retiro', 'En camino', 'Entregado'];

  // 1. Cargar colección 'clientes'
  useEffect(() => {
    const qClientes = query(collection(db, 'clientes'));
    const unsubscribeClientes = onSnapshot(qClientes, (snapshot) => {
      const mapa = {};
      snapshot.docs.forEach(doc => {
        mapa[doc.id] = doc.data();
      });
      setClientesMap(mapa);
    });

    return () => unsubscribeClientes();
  }, []);

  // 2. Cargar colección 'pedidos'
  useEffect(() => {
    const qPedidos = query(collection(db, 'pedidos'));
    const unsubscribePedidos = onSnapshot(qPedidos, (snapshot) => {
      const pedidosData = snapshot.docs.map(documento => {
        const datos = documento.data();
        return { ...datos, numeroPedido: datos.codigo || datos.codigoPedido || datos.numeroPedido || datos.id || documento.id, id: documento.id, firestoreId: documento.id };
      });
      setPedidos(pedidosData);
    });

    return () => unsubscribePedidos();
  }, []);

  const actualizarEstado = async (idPedido, nuevoEstado) => {
    try {
      const pedidoRef = doc(db, 'pedidos', idPedido);
      await updateDoc(pedidoRef, { estado: nuevoEstado });
    } catch (error) {
      console.error("Error al actualizar el estado:", error);
    }
  };

  // Extrae el nombre buscando en 'entrega', en la colección 'clientes' o directamente
  const obtenerNombreCliente = (pedido) => {
    // 1. Buscar dentro del objeto 'entrega' (ej: entrega.nombre / entrega.apellido)
    if (pedido.entrega) {
      const nom = pedido.entrega.nombre || pedido.entrega.nombres || '';
      const ape = pedido.entrega.apellido || pedido.entrega.apellidos || '';
      if (nom || ape) return `${nom} ${ape}`.trim();
    }

    // 2. Buscar si clienteId coincide con la colección de 'clientes'
    const idRef = pedido.clienteId || pedido.uid || pedido.idUsuario;
    if (idRef && clientesMap[idRef]) {
      const datosCliente = clientesMap[idRef];
      return `${datosCliente.nombres || datosCliente.nombre || ''} ${datosCliente.apellidos || datosCliente.apellido || ''}`.trim();
    }

    // 3. Buscar si vienen directo en la raíz del documento
    if (pedido.nombres || pedido.nombre) {
      const nom = pedido.nombres || pedido.nombre || '';
      const ape = pedido.apellidos || pedido.apellido || '';
      return `${nom} ${ape}`.trim();
    }

    return 'Anónimo';
  };

  // Filtrado insensible a mayúsculas/minúsculas
  const pedidosFiltrados = filtro === 'todos'
    ? pedidos
    : pedidos.filter(p => (p.estado || 'recibido').toLowerCase().trim() === filtro.toLowerCase().trim());

  // Contador de pendientes (busca "recibido" sin importar mayúsculas)
  const cantidadPendientes = pedidos.filter(p => {
    const est = (p.estado || 'recibido').toLowerCase().trim();
    return !p.estado || est === 'recibido' || est === 'pendiente';
  }).length;

  return (
    <div style={{ padding: '10px' }}>
     
      {/* Encabezado */}
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '20px' }}>
        <h2 style={{ margin: 0 }}>Pedidos desde el Portal Web</h2>
       
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '10px' }}>
          <button className="btn btn-danger" onClick={() => setMostrarMonitor(false)} style={{ margin: 0 }}>
            Volver a la Caja
          </button>
          <div style={{ backgroundColor: '#ffc107', color: '#000', padding: '5px 15px', borderRadius: '5px', fontWeight: 'bold' }}>
            Pedidos Pendientes: {cantidadPendientes}
          </div>
        </div>
      </header>

      {/* Filtros */}
      <nav style={{ display: 'flex', gap: '10px', marginBottom: '20px', flexWrap: 'wrap' }}>
        <button className="btn btn-secondary" onClick={() => setFiltro('todos')}>Todos</button>
        <button className="btn btn-secondary" onClick={() => setFiltro('recibido')}>Recibidos</button>
        <button className="btn btn-secondary" onClick={() => setFiltro('preparando')}>Preparando</button>
        <button className="btn btn-secondary" onClick={() => setFiltro('en_camino')}>En camino</button>
        <button className="btn btn-secondary" onClick={() => setFiltro('entregado')}>Finalizados</button>
      </nav>

      {/* Grid de Pedidos */}
      <main style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '15px' }}>
        {pedidosFiltrados.map(pedido => {
          // Normaliza la opción seleccionada con la lista de 'estados'
          const estadoNormalizado = estados.find(e => e.toLowerCase() === (pedido.estado || '').toLowerCase()) || 'Recibido';

          return (
            <div key={pedido.id} style={{ border: '1px solid #ccc', padding: '15px', borderRadius: '8px' }}>
              <h3 style={{ marginTop: 0 }}>ID: {pedido.id.slice(-6).toUpperCase()}</h3>
             
              <p><strong>Cliente:</strong> {obtenerNombreCliente(pedido)}</p>
              <p><strong>Total:</strong> ${pedido.total || pedido.montoTotal || 0}</p>
              <p><strong>Estado:</strong> {pedido.estado || 'recibido'}</p>
             
              <div style={{ marginTop: '15px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <select
                  value={estadoNormalizado}
                  onChange={(e) => actualizarEstado(pedido.id, e.target.value)}
                  style={{ padding: '5px' }}
                >
                  {estados.map(est => (
                    <option key={est} value={est}>{est}</option>
                  ))}
                </select>
                <button className="btn btn-secondary" onClick={() => setPedidoSeleccionado(pedido)}>
                  Ver detalle
                </button>
              </div>
            </div>
          );
        })}

        {pedidosFiltrados.length === 0 && (
          <p style={{ gridColumn: '1 / -1' }}>Aún no hay pedidos registrados con el filtro seleccionado.</p>
        )}
      </main>

      {/* Modal / Sección de Detalle */}
      {pedidoSeleccionado && (
        <div style={{ marginTop: '20px', borderTop: '2px solid #eee', paddingTop: '20px' }}>
          <h3>Detalle del Pedido: {pedidoSeleccionado.id.slice(-6).toUpperCase()}</h3>
          <p><strong>Cliente:</strong> {obtenerNombreCliente(pedidoSeleccionado)}</p>
          {pedidoSeleccionado.entrega?.direccion && (
            <p><strong>Dirección:</strong> {pedidoSeleccionado.entrega.direccion}</p>
          )}
          {pedidoSeleccionado.entrega?.telefono && (
            <p><strong>Teléfono:</strong> {pedidoSeleccionado.entrega.telefono}</p>
          )}
         
          <h4>Productos:</h4>
          <ul>
            {pedidoSeleccionado.productos?.map((prod, index) => (
              <li key={index}>{prod.cantidad || 1}x {prod.nombre} - ${prod.precio}</li>
            ))}
          </ul>
          <button className="btn btn-secondary" onClick={() => setPedidoSeleccionado(null)} style={{ marginTop: '10px' }}>
            Cerrar detalle
          </button>
        </div>
      )}
    </div>
  );
}
