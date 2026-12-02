import React, { useEffect, useState } from 'react';
import { collection, doc, onSnapshot, query, runTransaction, serverTimestamp, updateDoc } from 'firebase/firestore';
import { useNavigate } from 'react-router-dom';
import Reloj from './Reloj';
import CashierInventoryButton from '../components/CashierInventoryButton';
import { db } from '../firebase';
import { cerrarSesion } from '../models/authModel';
import { useAuth } from '../controllers/AuthContext';
import '../styles/views/delivery.css';
import TourGuiado from '../components/TourGuiado';

const estadosPedido = [
  { id: 'pendiente', nombre: 'Pendiente' },
  { id: 'preparando', nombre: 'En preparación' },
  { id: 'listo_cocina', nombre: 'Preparación terminada · espera caja' },
  { id: 'listo_para_retiro', nombre: 'Listo para retiro' },
  { id: 'listo_despacho', nombre: 'Listo para despacho' },
  { id: 'listo_para_despacho', nombre: 'Listo para despacho' },
  { id: 'recibido', nombre: 'Recibido' },
  { id: 'en_camino', nombre: 'En camino' },
  { id: 'entregado', nombre: 'Entregado' },
];

const normalizarEstado = (estado) => String(estado || 'recibido')
  .trim()
  .toLowerCase()
  .replaceAll(' ', '_')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '');


const modalidadPedido = (pedido) => {
  const valores = [pedido.modalidad, pedido.modalidadEntrega, pedido.tipoEntrega, pedido.entrega?.modalidad, pedido.entrega?.tipo, pedido.metodoEntrega, pedido.tipo]
    .map(normalizarEstado);
  return valores.some((valor) => ['presencial', 'local', 'pickup', 'takeaway'].includes(valor) || valor.includes('retiro') || valor.includes('presencial'))
    ? 'retiro'
    : 'delivery';
};


const esPedidoPresencial = (pedido) => {
  const modalidad = normalizarEstado(pedido.modalidad || pedido.modalidadEntrega || pedido.tipoEntrega || pedido.entrega?.modalidad || pedido.entrega?.tipo || pedido.metodoEntrega);
  return modalidad.includes('presencial') || modalidad.includes('retiro') || modalidad.includes('local');
};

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

  // Prefer the full delivery address over a label such as "casa" or "trabajo".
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


const obtenerIndiceEstado = (estado) => Math.max(0, estadosPedido.findIndex((item) => item.id === normalizarEstado(estado)));

const formatearFechaHora = (valor) => {
  if (!valor) return '-';
  const fecha = typeof valor.toDate === 'function' ? valor.toDate() : new Date(valor);
  return Number.isNaN(fecha.getTime()) ? '-' : fecha.toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' });
};

const fechaPedido = (pedido) => {
  const valor = pedido.creadoEn || pedido.createdAt || pedido.fecha;
  const fecha = valor?.toDate?.() || new Date(valor || 0);
  return Number.isNaN(fecha.getTime()) ? 0 : fecha.getTime();
};
const agregarEventoHistorial = (pedido, evento) => {
  const historial = Array.isArray(pedido.historialEstados) ? pedido.historialEstados : [];
  const inicial = historial.length ? [] : [{
    estado: pedido.estado || 'recibido',
    fecha: pedido.creadoEn?.toDate?.()?.toISOString?.() || (pedido.creadoEn?.seconds ? new Date(pedido.creadoEn.seconds * 1000).toISOString() : pedido.creadoEn || pedido.createdAt || pedido.fecha || new Date().toISOString()),
    actorNombre: 'Sistema',
    actorRol: 'sistema',
  }];
  return [...historial, ...inicial, evento];
};

// Tour guiado del panel de repartos (HU-50). Los pasos cuyo elemento no exista se omiten
// (por ejemplo, el vehículo si aún no lo has completado, o el detalle de un pedido si no hay pedidos).
const PASOS_TOUR_REPARTOS = [
  { target: '[data-tour="perfil"]', content: 'Tu perfil: toca tu foto para cambiarla y para editar tu correo y tu teléfono.' },
  { target: '[data-tour="rep-vehiculo"]', content: 'Tu vehículo de reparto: marca, color y patente. "Editar vehículo" los actualiza. Si aún no los completas, el sistema te los pide al tomar tu primer pedido.' },
  { target: '[data-tour="rep-lista"]', content: 'Pedidos activos en tiempo real, con la cantidad de pedidos que hay ahora. Si no hay ninguno, verás el aviso "No hay pedidos pendientes por ahora".' },
  { target: '[data-tour="rep-pedido"]', content: 'Cada pedido muestra el cliente, la dirección, el teléfono, los productos y cómo cobrar. Al tomar un pedido disponible queda asignado y pasa a En camino. Al llegar al domicilio, marca la llegada y luego ingresa el código que te entrega el cliente.' },
];

const esPedidoPendiente = (estado) => ['recibido', 'recibidos', 'pendiente', 'pendientes'].includes(normalizarEstado(estado));
const puedeTomarDelivery = (pedido) => ['listo_despacho', 'listo_para_despacho'].includes(normalizarEstado(pedido.estado));
function Delivery({ notify }) {
  const navigate = useNavigate();
  const { usuario: sesion } = useAuth();
  const [pedidos, setPedidos] = useState([]);
  const [clientesMap, setClientesMap] = useState({});
  const [actualizandoId, setActualizandoId] = useState('');
  const [codigosFinales, setCodigosFinales] = useState({});
  const [vehiculoAbierto, setVehiculoAbierto] = useState(false);
  const [vehiculo, setVehiculo] = useState({ patente: '', marcaAuto: '', colorAuto: '' });

  useEffect(() => {
    // No se ordena desde Firestore: pedidos creados por el portal antiguo no
    // siempre tienen `creadoEn` y quedaban invisibles para el repartidor.
    const consulta = query(collection(db, 'pedidos'));
    const cancelarClientes = onSnapshot(query(collection(db, 'clientes')), (resultado) => {
      setClientesMap(Object.fromEntries(resultado.docs.map((documento) => [documento.id, documento.data()])));
    }, (error) => console.warn('No se pudieron cargar los nombres de clientes:', error));
    const cancelarEscucha = onSnapshot(
      consulta,
      (resultado) => {
        const pedidosActualizados = resultado.docs

          .map((documento) => {
            const datos = documento.data();
            return { ...datos, numeroPedido: datos.codigo || datos.codigoPedido || datos.numeroPedido || datos.id || documento.id, id: documento.id, firestoreId: documento.id };
          })
          .filter((pedido) => normalizarEstado(pedido.estado) !== 'entregado')

          .map((documento) => ({ ...documento.data(), id: documento.id }))
          .filter((pedido) => normalizarEstado(pedido.estado) !== 'entregado' && !esPedidoPresencial(pedido))

          .sort((a, b) => fechaPedido(b) - fechaPedido(a));
        setPedidos(pedidosActualizados);
      },
      (error) => {
        console.error('No se pudieron escuchar pedidos:', error);
        notify('No se pudieron cargar los pedidos de delivery.', 'error');
      },
    );

    return () => { cancelarEscucha(); cancelarClientes(); };
  }, [notify]);

  if (!sesion) {
    setTimeout(() => navigate('/login'), 0);
    return null;
  }

  const datosAutoCompletos = Boolean(sesion.patente && sesion.colorAuto && sesion.marcaAuto);

  const repartidorId = sesion.uid || sesion.user;
  const pedidosVisibles = pedidos.filter((pedido) => (
    modalidadPedido(pedido) === 'delivery'
    && (pedido.repartidorId === repartidorId
      || (!pedido.repartidorId && puedeTomarDelivery(pedido)))
  ));

  const datosRepartidor = {
    repartidorId,
    repartidorNombre: [sesion.nombre, sesion.apellido].filter(Boolean).join(' ') || sesion.user,
    repartidorAuto: {
      patente: sesion.patente || '',
      color: sesion.colorAuto || '',
      marca: sesion.marcaAuto || '',
    },
  };

  const tomarPedido = async (pedido) => {
    setActualizandoId(pedido.id);
    try {


      await runTransaction(db, async (transaccion) => {
        const referencia = doc(db, 'pedidos', pedido.firestoreId || pedido.id);
        const captura = await transaccion.get(referencia);

        if (!captura.exists()) throw new Error('El pedido ya no existe.');

        const pedidoActual = captura.data();
        if (!puedeTomarDelivery(pedidoActual)) {
          throw new Error(normalizarEstado(pedidoActual.estado) === 'listo_cocina'
            ? 'Cocina terminó el pedido. Espera a que caja confirme el despacho antes de tomarlo.'
            : 'Solo puedes tomar pedidos confirmados por caja como listos para despacho.');
        }
        if (pedidoActual.repartidorId && pedidoActual.repartidorId !== repartidorId) {
          throw new Error('Otro repartidor ya tomó este pedido.');
        }
        if (pedidoActual.repartidorId === repartidorId) throw new Error('Este pedido ya está asignado a tu cuenta.');

        transaccion.update(referencia, {
          estado: 'en_camino',
          repartidorEnDomicilio: false,
          tomadoEn: serverTimestamp(),
          actualizadoEn: serverTimestamp(),
          historialEstados: agregarEventoHistorial(pedidoActual, { estado: 'en_camino', fecha: new Date().toISOString(), actorNombre: datosRepartidor.repartidorNombre, actorRol: 'delivery' }),
          ...datosRepartidor,
        });
      });

      notify('Pedido tomado y marcado En camino. Marca la llegada al domicilio para ingresar el código.', 'success');
    } catch (error) {
      console.error('No se pudo actualizar pedido:', error);
      notify(error.message || 'No se pudo tomar el pedido en Firebase.', 'error');
    } finally {
      setActualizandoId('');
    }
  };


  const guardarVehiculo = async (evento) => {
    evento.preventDefault();
    const datos = {
      patente: vehiculo.patente.trim().toUpperCase(),
      marcaAuto: vehiculo.marcaAuto.trim(),
      colorAuto: vehiculo.colorAuto.trim(),
    };
    if (!datos.patente || !datos.marcaAuto || !datos.colorAuto) {
      notify('Completa patente, marca y color del vehículo.', 'error');
      return;
    }
    try {
      await updateDoc(doc(db, 'usuarios', sesion.perfilId || repartidorId), datos);
      setVehiculoAbierto(false);
      notify('Datos del vehículo guardados.', 'success');
    } catch (error) {
      console.error('No se pudieron guardar los datos del vehículo:', error);
      notify('No se pudieron guardar los datos del vehículo.', 'error');
    }
  };

  const iniciarDespacho = async (pedido) => {
    setActualizandoId(pedido.id);
    try {
      await runTransaction(db, async (transaccion) => {
        const referencia = doc(db, 'pedidos', pedido.firestoreId || pedido.id);
        const captura = await transaccion.get(referencia);
        if (!captura.exists()) throw new Error('El pedido ya no existe.');
        const actual = captura.data();
        if (actual.repartidorId !== repartidorId) throw new Error('Este pedido no está asignado a tu cuenta.');
        if (!puedeTomarDelivery(actual)) throw new Error('El pedido ya no está listo para despacho.');
        transaccion.update(referencia, {
          estado: 'en_camino', actualizadoEn: serverTimestamp(), ...datosRepartidor,
          historialEstados: agregarEventoHistorial(actual, { estado: 'en_camino', fecha: new Date().toISOString(), actorNombre: datosRepartidor.repartidorNombre, actorRol: 'delivery' }),
        });
      });
      notify('Pedido marcado En camino.', 'success');
    } catch (error) {
      notify(error.message || 'No se pudo actualizar el pedido.', 'error');
    } finally { setActualizandoId(''); }
  };

  const marcarLlegadaDomicilio = async (pedido) => {
    setActualizandoId(pedido.id);
    try {
      await runTransaction(db, async (transaccion) => {
        const referencia = doc(db, 'pedidos', pedido.firestoreId || pedido.id);
        const captura = await transaccion.get(referencia);
        if (!captura.exists()) throw new Error('El pedido ya no existe.');
        const actual = captura.data();
        if (actual.repartidorId !== repartidorId) throw new Error('Este pedido no está asignado a tu cuenta.');
        if (normalizarEstado(actual.estado) !== 'en_camino') throw new Error('El pedido debe estar en camino para registrar la llegada.');
        transaccion.update(referencia, {
          repartidorEnDomicilio: true,
          llegadaDomicilioEn: serverTimestamp(),
          actualizadoEn: serverTimestamp(),
        });
      });
      notify('Llegada registrada. Solicita al cliente el código de entrega.', 'success');
    } catch (error) {
      notify(error.message || 'No se pudo registrar la llegada al domicilio.', 'error');
    } finally {
      setActualizandoId('');
    }
  };


  const completarPedido = async (pedido) => {
    const codigoIngresado = String(codigosFinales[pedido.id] || '').trim();

    if (codigoIngresado.toUpperCase() !== String(pedido.codigoFinal || '').trim().toUpperCase()) {
      notify('El código final no coincide. Pídeselo al cliente y vuelve a intentar.', 'error');
      return;
    }

    setActualizandoId(pedido.id);
    try {
      await runTransaction(db, async (transaccion) => {
        const referencia = doc(db, 'pedidos', pedido.firestoreId || pedido.id);
        const captura = await transaccion.get(referencia);

        if (!captura.exists()) throw new Error('El pedido ya no existe.');

        const pedidoActual = captura.data();
        if (pedidoActual.repartidorId !== repartidorId) {
          throw new Error('Este pedido esta tomado por otro repartidor.');
        }
        if (pedidoActual.repartidorEnDomicilio !== true) {
          throw new Error('Registra primero la llegada al domicilio antes de ingresar el código.');
        }

        transaccion.update(referencia, {
          estado: 'entregado',
          actualizadoEn: serverTimestamp(),
          entregadoEn: serverTimestamp(),
          historialEstados: agregarEventoHistorial(pedidoActual, { estado: 'entregado', fecha: new Date().toISOString(), actorNombre: datosRepartidor.repartidorNombre, actorRol: 'delivery' }),
          ...datosRepartidor,
        });
      });

      setCodigosFinales((actuales) => ({ ...actuales, [pedido.id]: '' }));
      notify('Pedido completado con código final.', 'success');
    } catch (error) {
      console.error('No se pudo completar pedido:', error);
      notify(error.message || 'No se pudo completar el pedido.', 'error');
    } finally {
      setActualizandoId('');
    }
  };

  return (
    <main className="dashboard-page">
      <header className="dashboard-topbar">
        <div>

          <p className="eyebrow">Delivery: {sesion.nombre || sesion.user || sesion.email}</p>
          <h1>Panel de repartos</h1>
          <Reloj />
        </div>
        <div className="admin-actions">
          <CashierInventoryButton />
          {['admin', 'supervisor', 'administrador'].includes(String(sesion.rol || '').trim().toLowerCase()) && <button className="btn btn-secondary" onClick={() => navigate('/admin')}>Volver a administración</button>}
          <button className="btn btn-danger" onClick={() => cerrarSesion(navigate)}>Cerrar sesión</button>
        </div>
      </header>

      {datosAutoCompletos && <section data-tour="rep-vehiculo" className="work-panel vehicle-panel">
        <div><h2>Vehículo de reparto</h2><p className="muted">{sesion.marcaAuto} · {sesion.colorAuto} · {sesion.patente}</p></div>
        <button className="btn btn-secondary" type="button" onClick={() => { setVehiculo({ patente: sesion.patente || '', marcaAuto: sesion.marcaAuto || '', colorAuto: sesion.colorAuto || '' }); setVehiculoAbierto(!vehiculoAbierto); }}>Editar vehículo</button>
      </section>}
      {vehiculoAbierto && <section className="work-panel vehicle-panel"><h2>Completa tu vehículo</h2>
        <form className="vehicle-form" onSubmit={guardarVehiculo}>
          <input className="field" placeholder="Patente" value={vehiculo.patente} onChange={(e) => setVehiculo({ ...vehiculo, patente: e.target.value })} required />
          <input className="field" placeholder="Marca" value={vehiculo.marcaAuto} onChange={(e) => setVehiculo({ ...vehiculo, marcaAuto: e.target.value })} required />
          <input className="field" placeholder="Color" value={vehiculo.colorAuto} onChange={(e) => setVehiculo({ ...vehiculo, colorAuto: e.target.value })} required />
          <button className="btn btn-primary" type="submit">Guardar vehículo</button>
        </form>
      </section>}


      <section data-tour="rep-lista" className="work-panel delivery-panel">
        <div className="delivery-panel-head">
          <div>
            <p className="eyebrow">Pedidos en tiempo real</p>
            <h2>Pedidos activos</h2>
            <p className="muted">
              {datosAutoCompletos
                ? 'Actualiza el estado para que el cliente lo vea al instante en seguimiento.'
                : 'Los pedidos están visibles. Completa el vehículo al intentar tomar tu primer pedido.'}
            </p>
          </div>
          <strong>{pedidosVisibles.length} pedido(s)</strong>
        </div>

        {pedidosVisibles.length === 0 ? (
          <p className="muted delivery-empty">No hay pedidos pendientes por ahora.</p>
        ) : (
          <div className="delivery-order-list">
            {pedidosVisibles.map((pedido) => {
              const indiceEstado = obtenerIndiceEstado(pedido.estado);
              const totalCobrar = Number(pedido.total || pedido.totales?.total || pedido.montoTotal || 0);
              const metodoPago = normalizarEstado(pedido.pago?.metodo || pedido.metodoPago || '');
              const montoEfectivo = Number(pedido.pago?.montoEfectivo ?? pedido.montoEfectivo ?? 0);
              const esPagoEfectivo = metodoPago.includes('efectivo');
              const requiereMaquina = ['tarjeta', 'debito', 'credito', 'redcompra'].some((metodo) => metodoPago.includes(metodo));
              const indicacionPago = esPagoEfectivo
                ? (montoEfectivo > 0
                  ? `Efectivo: recibe $${montoEfectivo.toLocaleString('es-CL')} · vuelto $${Math.max(0, montoEfectivo - totalCobrar).toLocaleString('es-CL')}`
                  : `Cobrar $${totalCobrar.toLocaleString('es-CL')} en efectivo`)
                : requiereMaquina
                  ? `Llevar máquina · cobrar $${totalCobrar.toLocaleString('es-CL')} con tarjeta`
                  : `Pago: ${pedido.pago?.metodo || pedido.metodoPago || 'No indicado'} · total $${totalCobrar.toLocaleString('es-CL')}`;
              const clienteDirecto = pedido.cliente && typeof pedido.cliente === 'object'
                ? pedido.cliente
                : pedido.entrega || pedido.datosCliente || pedido.usuario || {};
              const idCliente = pedido.clienteId || pedido.uid || pedido.idUsuario || pedido.usuarioId || clienteDirecto.uid || clienteDirecto.id || (typeof pedido.cliente === 'string' ? pedido.cliente : '');
              const perfilCliente = clientesMap[idCliente] || {};
              const cliente = { ...perfilCliente, ...clienteDirecto };
              const nombreCliente = [
                cliente.nombre || cliente.nombres || pedido.nombre || pedido.nombres,
                cliente.apellido || cliente.apellidos || pedido.apellido || pedido.apellidos,
              ].filter(Boolean).join(' ') || (typeof pedido.cliente === 'string' ? pedido.cliente : 'Cliente');
              const nombreClienteVisible = cliente.nombreCompleto || cliente.nombreCliente || pedido.nombreCliente || pedido.clienteNombre || nombreCliente;
              const direccionCliente = obtenerDireccionPedido(pedido, clienteDirecto, perfilCliente);
              const telefonoCliente = cliente.telefono || pedido.telefono || '-';

              const asignadoAMi = pedido.repartidorId === repartidorId;
              const esPedidoEnCurso = normalizarEstado(pedido.estado) === 'en_camino' && asignadoAMi;
              const llegoAlDomicilio = pedido.repartidorEnDomicilio === true;


              return (
                <article data-tour="rep-pedido" className="delivery-order" key={pedido.id}>
                  <div className="delivery-order-main">

                    <span className="delivery-order-code">#{pedido.codigo || pedido.codigoPedido || pedido.numeroPedido || pedido.folio || pedido.id.slice(0, 6).toUpperCase()}</span>
                    <h3>{nombreClienteVisible}</h3>

                    <p>{direccionCliente}</p>
                    <small>{telefonoCliente} · {formatearFechaHora(pedido.creadoEn || pedido.createdAt || pedido.fecha)}</small>
                    <small className="delivery-payment-note">{indicacionPago}</small>
                  </div>

                  <div className="delivery-products">
                    {(pedido.productos || []).map((producto) => (
                      <span key={`${pedido.id}-${producto.id}`}>
                        {producto.cantidad}x {producto.nombre}
                      </span>
                    ))}
                  </div>

                  <div className="delivery-state">
                    <span className={esPedidoPendiente(pedido.estado) ? 'delivery-pending-state' : ''}>{esPedidoPendiente(pedido.estado) ? 'Pendiente' : estadosPedido[indiceEstado]?.nombre || 'Pendiente'}</span>
                    <strong>${totalCobrar.toLocaleString('es-CL')}</strong>
                    {asignadoAMi ? (
                      <>
                        {puedeTomarDelivery(pedido) && <button className="btn btn-secondary" disabled={actualizandoId === pedido.id} onClick={() => iniciarDespacho(pedido)}>En camino</button>}
                        {esPedidoEnCurso && !llegoAlDomicilio && <button className="btn btn-secondary" disabled={actualizandoId === pedido.id} onClick={() => marcarLlegadaDomicilio(pedido)}>Llegué al domicilio</button>}
                        {esPedidoEnCurso && llegoAlDomicilio && <>
                          <input
                          className="field delivery-code-field"
                          type="text"
                          inputMode="text"
                          autoCapitalize="characters"
                          maxLength="12"
                          placeholder="Código de entrega"
                          value={codigosFinales[pedido.id] || ''}
                          onChange={(evento) => setCodigosFinales({
                            ...codigosFinales,
                            [pedido.id]: evento.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 12),
                          })}
                          />
                          <button
                            className="btn btn-primary"
                            disabled={actualizandoId === pedido.id}
                            onClick={() => completarPedido(pedido)}
                          >
                            Completar entrega
                          </button>
                        </>}
                      </>
                    ) : puedeTomarDelivery(pedido) ? (
                      <button
                        className="btn btn-primary"
                        disabled={actualizandoId === pedido.id}
                        onClick={() => {
                          if (!datosAutoCompletos) {
                            setVehiculo({ patente: '', marcaAuto: '', colorAuto: '' });
                            setVehiculoAbierto(true);
                            return;
                          }
                          tomarPedido(pedido);
                        }}
                      >
                        {datosAutoCompletos ? 'Tomar pedido · En camino' : 'Completa tu vehículo'}
                      </button>
                    ) : (
                      <small className="muted">{normalizarEstado(pedido.estado) === 'listo_cocina' ? 'Esperando confirmación de caja' : 'Disponible para delivery cuando caja confirme el despacho'}</small>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <TourGuiado steps={PASOS_TOUR_REPARTOS} />
    </main>
  );
}

export default Delivery;
