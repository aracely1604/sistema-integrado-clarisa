import {
  doc, getDoc, updateDoc, setDoc, query, onSnapshot,
  collection, runTransaction, serverTimestamp, where, orderBy, limit, getDocs, writeBatch, arrayUnion,
} from 'firebase/firestore';
import { getAuth } from 'firebase/auth';
import { db } from '../firebase';
import { productosColRef, modificacionesProductoColRef } from '../models/LocalModel';
import { LocalProductoModel } from '../models/LocalProductoModel';
import { HistorialStockModel, TIPOS_MOVIMIENTO_STOCK } from '../models/HistorialStockModel';
import { errorCostoReposicion } from '../models/CostoModel';
import { candidatoDeTransferencia } from './HistorialStockControl';
import { suscribirCompartido } from './SuscripcionesCompartidas';

// ─── Utilidades ───
const HISTORIAL_STOCK_COLLECTION = 'historialStock';

function historialStockColRef() {
  return collection(db, HISTORIAL_STOCK_COLLECTION);
}

function esVacio(valor) {
  return valor === '' || valor === null || valor === undefined;
}

function extraerUsuarioId(usuario) {
  if (!usuario) return null;
  if (typeof usuario === 'string') return usuario;
  return usuario.uid ?? null;
}

// ─── Validación (producto por local: stock mínimo / precio de venta) ───
function validarProductoLocal({ stockMinimo, precioVenta, oferta }) {
  const errores = {};

  const minimo = Number(stockMinimo);
  if (esVacio(stockMinimo) || Number.isNaN(minimo) || minimo < 0) {
    errores.stockMinimo = 'Ingresa un stock mínimo válido';
  }

  const precio = Number(precioVenta);
  if (esVacio(precioVenta) || Number.isNaN(precio) || precio <= 0) {
    errores.precioVenta = 'Ingresa un precio de venta válido';
  }

  if (!esVacio(oferta)) {
    const precioOferta = Number(oferta);
    if (Number.isNaN(precioOferta) || precioOferta < 0) {
      errores.oferta = 'Ingresa un precio de oferta válido';
    }
  }

  if (Object.keys(errores).length > 0) {
    const err = new Error('Datos de producto de local inválidos');
    err.errores = errores;
    throw err;
  }
}

// Valor antiguo guardado en el local (el contenido ahora vive en el producto global): solo se lee como respaldo
function conContenido(modelo, datos) {
  modelo.contenidoPorUnidad = Number(datos.contenidoPorUnidad) || 0;
  modelo.unidadContenido = datos.unidadContenido ?? null;
  return modelo;
}

// ─── Ver si un producto (global) ya está registrado en este local ───
export async function obtenerProductoLocal(local, idProducto) {
  if (!idProducto) return null;
  const ref = doc(productosColRef(local), idProducto);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  return conContenido(LocalProductoModel.fromFirebase(snap.id, snap.data()), snap.data());
}

// ─── Registrar un producto global dentro de este local ───
export async function crearProductoEnLocal(local, idProducto, form) {
  if (!idProducto) {
    const err = new Error('Falta seleccionar un producto del catálogo global');
    err.errores = { general: 'Selecciona o verifica un producto antes de guardar' };
    throw err;
  }

  validarProductoLocal(form);

  const precioOferta = esVacio(form.oferta) ? 0 : Number(form.oferta);
  if (precioOferta > 0 && precioOferta >= Number(form.precioVenta)) {
    const err = new Error('El precio de oferta debe ser menor al precio de venta');
    err.errores = { oferta: 'El precio de oferta debe ser menor al precio de venta' };
    throw err;
  }

  const existente = await obtenerProductoLocal(local, idProducto);
  if (existente) {
    const err = new Error('Este producto ya está registrado en este local');
    err.errores = { general: 'Este producto ya está registrado en este local' };
    throw err;
  }

  const producto = new LocalProductoModel({
    idProducto,
    stockActual: 0,
    stockMinimo: form.stockMinimo,
    precioVenta: form.precioVenta,
    activo: true,
    oferta: precioOferta,
    ofertaActiva: false,
    usoReceta: Boolean(form.usoReceta),
    venta: form.usoReceta ? Boolean(form.venta) : true,
  });

  const ref = doc(productosColRef(local), idProducto);
  await setDoc(ref, producto.toFirebase());
  return producto;
}

// ─── Actualizar stock mínimo / precio de venta / precio de oferta de un producto ───
export async function actualizarProductoLocal(local, idProducto, cambios, opciones = {}) {
  validarProductoLocal(cambios);
  const { usuario = null } = opciones;

  const ref = doc(productosColRef(local), idProducto);
  const nuevoMinimo = Number(cambios.stockMinimo);
  const nuevoPrecio = Number(cambios.precioVenta);
  const usuarioId = extraerUsuarioId(usuario);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) {
      const err = new Error('El producto no está registrado en este local');
      err.errores = { general: 'El producto no está registrado en este local' };
      throw err;
    }

    const actual = snap.data();
    const minimoAnterior = Number(actual.stockMinimo) || 0;
    const precioAnterior = Number(actual.precioVenta) || 0;
    const ofertaAnterior = Number(actual.oferta) || 0;
    const nuevaOferta = esVacio(cambios.oferta) ? ofertaAnterior : Number(cambios.oferta);

    if (nuevaOferta > 0 && nuevaOferta >= nuevoPrecio) {
      const err = new Error('El precio de oferta debe ser menor al precio de venta');
      err.errores = { oferta: 'El precio de oferta debe ser menor al precio de venta' };
      throw err;
    }

    const lista = [];
    if (minimoAnterior !== nuevoMinimo) {
      lista.push({ campo: 'stockMinimo', anterior: minimoAnterior, nuevo: nuevoMinimo });
    }
    if (precioAnterior !== nuevoPrecio) {
      lista.push({ campo: 'precioVenta', anterior: precioAnterior, nuevo: nuevoPrecio });
    }
    if (ofertaAnterior !== nuevaOferta) {
      lista.push({ campo: 'oferta', anterior: ofertaAnterior, nuevo: nuevaOferta });
    }

    const datosActualizados = {
      stockMinimo:   nuevoMinimo,
      precioVenta:   nuevoPrecio,
      oferta:        nuevaOferta,
      actualizadoEn: new Date().toISOString(),
    };
    if (nuevaOferta === 0 && actual.ofertaActiva) datosActualizados.ofertaActiva = false;
    tx.update(ref, datosActualizados);

    if (lista.length > 0) {
      tx.set(doc(modificacionesProductoColRef(local, idProducto)), {
        fecha: serverTimestamp(),
        usuario: usuarioId,
        cambios: lista,
      });
    }
  });
}

// ─── Completar oferta / ofertaActiva en productos que ya existían ───
export async function completarCamposOfertaEnLocal(local) {
  const snap = await getDocs(productosColRef(local));
  const pendientes = [];
  snap.docs.forEach((d) => {
    const data = d.data();
    const faltan = {};
    if (data.oferta === undefined) faltan.oferta = 0;
    if (data.ofertaActiva === undefined) faltan.ofertaActiva = false;
    if (Object.keys(faltan).length > 0) pendientes.push({ ref: d.ref, faltan });
  });

  for (let i = 0; i < pendientes.length; i += 400) {
    const batch = writeBatch(db);
    pendientes.slice(i, i + 400).forEach(({ ref, faltan }) => batch.update(ref, faltan));
    await batch.commit();
  }
  return pendientes.length;
}

// ─── Ajustar stock actual "a mano" (sin historial) ───
export async function ajustarStockLocal(local, idProducto, nuevoStockActual) {
  const ref = doc(productosColRef(local), idProducto);
  await updateDoc(ref, {
    stockActual:   Number(nuevoStockActual) || 0,
    actualizadoEn: new Date().toISOString(),
  });
}

// ─── Activar / desactivar producto en este local ───
export async function cambiarEstadoProductoLocal(local, idProducto, activo) {
  const ref = doc(productosColRef(local), idProducto);
  await updateDoc(ref, { activo, actualizadoEn: new Date().toISOString() });
}

// ─── Marcar / desmarcar "uso para receta" de un producto en este local ───
export async function cambiarUsoRecetaProductoLocal(local, idProducto, usoReceta) {
  const ref = doc(productosColRef(local), idProducto);
  await updateDoc(ref, {
    usoReceta: Boolean(usoReceta),
    venta: !usoReceta,
    actualizadoEn: new Date().toISOString(),
  });
}

// ─── Activar / desactivar la venta en caja de un producto en este local ───
export async function cambiarVentaProductoLocal(local, idProducto, venta) {
  const ref = doc(productosColRef(local), idProducto);
  await updateDoc(ref, { venta: Boolean(venta), actualizadoEn: new Date().toISOString() });
}

// ─── Activar / desactivar la oferta de un producto en este local ───
export async function cambiarOfertaActivaProductoLocal(local, idProducto, ofertaActiva) {
  const ref = doc(productosColRef(local), idProducto);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) {
      const err = new Error('El producto no está registrado en este local');
      err.errores = { general: 'El producto no está registrado en este local' };
      throw err;
    }
    if (ofertaActiva && !(Number(snap.data().oferta) > 0)) {
      const err = new Error('Define un precio de oferta antes de activarla');
      err.errores = { general: 'Define un precio de oferta antes de activarla' };
      throw err;
    }
    tx.update(ref, { ofertaActiva: Boolean(ofertaActiva), actualizadoEn: new Date().toISOString() });
  });
}

// ─── Merma por vencimiento: dar de baja TODO el stock de un producto vencido ───
export async function registrarMermaPorVencimiento(local, idProducto, opciones = {}) {
  const { usuario = null, fechaVencimiento = null, aUnidadPrecio = (cantidad) => cantidad } = opciones;

  const usuarioId = extraerUsuarioId(usuario) ?? getAuth().currentUser?.uid ?? null;
  if (!usuarioId) {
    const err = new Error('No hay un usuario autenticado');
    err.errores = { general: 'Debes iniciar sesión para registrar una merma' };
    throw err;
  }

  const ref = doc(productosColRef(local), idProducto);
  let resultado;

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) {
      const err = new Error('El producto no está registrado en este local');
      err.errores = { general: 'El producto no está registrado en este local' };
      throw err;
    }

    const datos = snap.data();
    const stockAnterior = Number(datos.stockActual) || 0;
    if (stockAnterior <= 0) {
      const err = new Error('El producto no tiene stock para dar de baja');
      err.errores = { general: 'El producto ya no tiene stock' };
      throw err;
    }

    const valorUnitario = Number(datos.precioVenta) || 0;
    const valorTotal = Math.round(valorUnitario * (Number(aUnidadPrecio(stockAnterior)) || 0) * 100) / 100;

    tx.update(ref, { stockActual: 0, actualizadoEn: new Date().toISOString() });

    const historial = new HistorialStockModel({
      fecha: serverTimestamp(),
      local,
      idProducto,
      tipoMovimiento: 'merma',
      cantidad: stockAnterior,
      stockAnterior,
      stockNuevo: 0,
      usuario: usuarioId,
      valorUnitario,
      valorTotal,
      fechaVencimiento: fechaVencimiento ?? null,
    });
    tx.set(doc(historialStockColRef()), historial.toFirebase());

    resultado = { stockAnterior, stockNuevo: 0, valorUnitario, valorTotal };
  });

  return resultado;
}

// ─── Proveedores que ya repusieron un producto (reconstrucción desde el historial) ───
export async function sincronizarProveedoresDeProducto(local, idProducto) {
  const snap = await getDocs(query(
    historialStockColRef(),
    where('local', '==', local),
    where('idProducto', '==', idProducto),
    where('tipoMovimiento', '==', 'reposicion'),
  ));
  const encontrados = [...new Set(snap.docs.map((d) => d.data().idProveedor).filter(Boolean))];

  const ref = doc(productosColRef(local), idProducto);
  await runTransaction(db, async (tx) => {
    const actual = await tx.get(ref);
    if (!actual.exists()) return;
    const existentes = Array.isArray(actual.data().idsProveedores) ? actual.data().idsProveedores : [];
    tx.update(ref, { idsProveedores: [...new Set([...existentes, ...encontrados])] });
  });
  return encontrados;
}

// ─── Suscripción en vivo a todos los productos de un local ───
// La escucha es compartida y sigue abierta un rato tras cerrar la pantalla (ver SuscripcionesCompartidas):
// reabrir el modal no vuelve a leer todos los productos, solo llegan los que cambiaron.
export function suscribirProductosLocal(local, callback) {
  return suscribirCompartido(`productosLocal:${local}`, (emitir) => {
    const q = query(productosColRef(local));
    return onSnapshot(q, (snap) => {
      emitir(snap.docs.map((d) => conContenido(LocalProductoModel.fromFirebase(d.id, d.data()), d.data())));
    });
  }, callback);
}

// ─── Movimientos de stock (Reposición / Transferencia / Devolución) ───
// ─── Vencimiento vigente de un producto en un local ───
const milisDe = (f) => (f && typeof f.toMillis === 'function' ? f.toMillis() : 0);

async function obtenerUltimaReposicionConocida(local, idProducto) {
  const ultimoDe = async (tipo) => {
    const snap = await getDocs(query(
      historialStockColRef(),
      where('local', '==', local),
      where('idProducto', '==', idProducto),
      where('tipoMovimiento', '==', tipo),
      orderBy('fecha', 'desc'),
      limit(1),
    ));
    return snap.docs[0]?.data() ?? null;
  };

  const [repo, transf] = await Promise.all([ultimoDe('reposicion'), ultimoDe('transferencia')]);

  const candidatos = [];
  if (repo?.fecha) {
    candidatos.push({ fecha: repo.fecha, vencimiento: repo.fechaVencimiento ?? null, orden: repo.fecha });
  }
  const deTransferencia = candidatoDeTransferencia(transf);
  if (deTransferencia) candidatos.push(deTransferencia);

  candidatos.sort((a, b) => milisDe(b.orden) - milisDe(a.orden));
  return candidatos[0] ?? null;
}

function vencimientoDe(ultimaReposicion) {
  const fecha = parsearFechaVencimiento(ultimaReposicion?.vencimiento);
  if (!fecha) return null;
  const ahora = new Date();
  const hoy = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
  return { fecha, dias: Math.round((fecha.getTime() - hoy.getTime()) / 86400000) };
}

function fechaVencidaDe(ultimaReposicion) {
  const v = vencimientoDe(ultimaReposicion);
  return v && v.dias < 0 ? v.fecha : null;
}

// ─── Bloqueo por vencimiento ───
const COMO_ELIMINAR_VENCIDO = 'Elimina ese stock vencido primero (Inventario → Por vencer → Eliminar stock vencido).';

function errorVencido(mensaje, campo = 'general') {
  const err = new Error('Producto vencido con stock: movimiento bloqueado');
  err.errores = { [campo]: mensaje };
  return err;
}

// ─── Transferir stock de un producto entre dos locales ───
export async function transferirProductoEntreLocales(idProducto, localOrigen, localDestino, cantidad, opciones = {}) {
  const { usuario = null, valorUnitario = null, requiereVencimiento = true } = opciones;

  const cant = Number(cantidad);
  if (!cant || cant <= 0) {
    const err = new Error('Cantidad de transferencia inválida');
    err.errores = { general: 'Ingresa una cantidad válida' };
    throw err;
  }
  if (localOrigen === localDestino) {
    const err = new Error('El local de destino debe ser distinto al de origen');
    err.errores = { general: 'Selecciona un local de destino distinto' };
    throw err;
  }

  const origenRef = doc(productosColRef(localOrigen), idProducto);
  const destinoRef = doc(productosColRef(localDestino), idProducto);
  const usuarioId = extraerUsuarioId(usuario);
  const valorTotal = esVacio(valorUnitario) ? null : Number(valorUnitario) * cant;

  const [ultimaOrigen, ultimaDestino] = await Promise.all([
    obtenerUltimaReposicionConocida(localOrigen, idProducto),
    obtenerUltimaReposicionConocida(localDestino, idProducto),
  ]);

  await runTransaction(db, async (tx) => {
    // ─── Lecturas primero (regla de las transacciones de Firestore) ───
    const origenSnap = await tx.get(origenRef);
    if (!origenSnap.exists()) {
      const err = new Error('El producto no está registrado en el local de origen');
      err.errores = { general: 'El producto no está registrado en el local de origen' };
      throw err;
    }
    const datosOrigen = origenSnap.data();
    const stockAnteriorOrigen = Number(datosOrigen.stockActual) || 0;
    if (stockAnteriorOrigen < cant) {
      const err = new Error('Stock insuficiente para transferir');
      err.errores = { general: 'Stock insuficiente para la transferencia' };
      throw err;
    }

    const destinoSnap = await tx.get(destinoRef);
    if (!destinoSnap.exists()) {
      const err = new Error('El producto no está registrado en el local de destino');
      err.errores = { localDestino: 'El producto no está registrado en el local de destino. Regístralo ahí primero.' };
      throw err;
    }
    const stockAnteriorDestino = Number(destinoSnap.data().stockActual) || 0;

    // ─── Bloqueo por stock vencido ───
    const vencidoOrigen = requiereVencimiento ? fechaVencidaDe(ultimaOrigen) : null;
    if (vencidoOrigen) {
      throw errorVencido(
        `No se puede transferir: el producto está vencido en este local (venció el ${formatearFechaDMY(vencidoOrigen)}) y todavía tiene stock. ${COMO_ELIMINAR_VENCIDO}`,
      );
    }
    const vencidoDestino = requiereVencimiento && stockAnteriorDestino > 0 ? fechaVencidaDe(ultimaDestino) : null;
    if (vencidoDestino) {
      throw errorVencido(
        `No se puede transferir: en el local de destino este producto está vencido (venció el ${formatearFechaDMY(vencidoDestino)}) y todavía tiene stock. Debe eliminarse allá antes de recibir más.`,
        'localDestino',
      );
    }

    // ─── Vencimiento que queda en el destino ───
    const vigenteDestino = stockAnteriorDestino === 0 || !ultimaDestino
      ? ultimaOrigen
      : (milisDe(ultimaDestino.orden) > milisDe(ultimaOrigen?.orden) ? ultimaDestino : ultimaOrigen);

    const camposSalida = {
      ultimaReposicionFecha: ultimaOrigen?.fecha ?? null,
      ultimaReposicionVencimiento: ultimaOrigen?.vencimiento ?? null,
      vencimientoVigente: true,
    };
    const camposEntrada = {
      ultimaReposicionFecha: vigenteDestino?.fecha ?? null,
      ultimaReposicionVencimiento: vigenteDestino?.vencimiento ?? null,
      vencimientoVigente: true,
    };

    const stockNuevoOrigen = stockAnteriorOrigen - cant;
    const stockNuevoDestino = stockAnteriorDestino + cant;
    const ahora = new Date().toISOString();

    // ─── Escrituras: stock en ambos locales ───
    tx.update(origenRef, { stockActual: stockNuevoOrigen, actualizadoEn: ahora });
    tx.update(destinoRef, { stockActual: stockNuevoDestino, actualizadoEn: ahora });

    // ─── Escrituras: los dos movimientos de historial ───
    const histSalida = new HistorialStockModel({
      fecha: serverTimestamp(),
      local: localOrigen,
      idProducto,
      tipoMovimiento: 'transferencia',
      cantidad: cant,
      stockAnterior: stockAnteriorOrigen,
      stockNuevo: stockNuevoOrigen,
      usuario: usuarioId,
      localRelacionado: localDestino,
      valorUnitario,
      valorTotal,
    });
    tx.set(doc(historialStockColRef()), { ...histSalida.toFirebase(), ...camposSalida });

    const histEntrada = new HistorialStockModel({
      fecha: serverTimestamp(),
      local: localDestino,
      idProducto,
      tipoMovimiento: 'transferencia',
      cantidad: cant,
      stockAnterior: stockAnteriorDestino,
      stockNuevo: stockNuevoDestino,
      usuario: usuarioId,
      localRelacionado: localOrigen,
      valorUnitario,
      valorTotal,
    });
    tx.set(doc(historialStockColRef()), { ...histEntrada.toFirebase(), ...camposEntrada });
  });
}

// ─── Reposición / Devolución: un solo local, siempre suman al stock ───
async function ejecutarMovimientoLocalConHistorial({
  local, idProducto, cantidad, tipoMovimiento, usuario, idProveedor, valorUnitario, fechaVencimiento,
  requiereVencimiento = true, unidadBase,
}) {
  const ref = doc(productosColRef(local), idProducto);
  const usuarioId = extraerUsuarioId(usuario);
  const valorTotal = esVacio(valorUnitario) ? null : Number(valorUnitario) * cantidad;
  let resultado;

  const ultimaReposicion = await obtenerUltimaReposicionConocida(local, idProducto);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) {
      const err = new Error('El producto no está registrado en este local');
      err.errores = { general: 'El producto no está registrado en este local' };
      throw err;
    }

    const stockAnterior = Number(snap.data().stockActual) || 0;

    const fechaVencida = requiereVencimiento ? fechaVencidaDe(ultimaReposicion) : null;

    if (tipoMovimiento === 'devolucion' && fechaVencida) {
      throw errorVencido(
        `No es posible hacer una devolución de un producto vencido (venció el ${formatearFechaDMY(fechaVencida)}).`,
      );
    }

    if (tipoMovimiento === 'reposicion' && stockAnterior > 0 && fechaVencida) {
      throw errorVencido(
        `No se puede reponer: el producto está vencido (venció el ${formatearFechaDMY(fechaVencida)}) y todavía tiene stock. ${COMO_ELIMINAR_VENCIDO}`,
      );
    }

    if (tipoMovimiento === 'reposicion') {
      const { precioVenta, usoReceta, venta } = snap.data();
      const errorCosto = errorCostoReposicion({
        valorUnitario, precioVenta, unidadBase, soloIngrediente: usoReceta === true && venta !== true,
      });
      if (errorCosto) {
        const err = new Error(errorCosto);
        err.errores = { valorUnitario: errorCosto };
        throw err;
      }
    }

    const stockNuevo = stockAnterior + cantidad;

    const vinculo = tipoMovimiento === 'reposicion' && idProveedor
      ? { idsProveedores: arrayUnion(idProveedor) }
      : {};
    tx.update(ref, { stockActual: stockNuevo, actualizadoEn: new Date().toISOString(), ...vinculo });

    const historial = new HistorialStockModel({
      fecha: serverTimestamp(),
      local,
      idProducto,
      tipoMovimiento,
      cantidad,
      stockAnterior,
      stockNuevo,
      usuario: usuarioId,
      idProveedor: idProveedor ?? null,
      valorUnitario,
      valorTotal,
      fechaVencimiento: fechaVencimiento ?? null,
    });
    tx.set(doc(historialStockColRef()), historial.toFirebase());

    resultado = { stockAnterior, stockNuevo };
  });

  return resultado;
}

// ─── Fecha de vencimiento ───
const MAX_ANIOS_VENCIMIENTO = 10;

function parsearFechaVencimiento(valor) {
  const texto = String(valor ?? '').trim();
  let m = texto.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  let dia, mes, anio;
  if (m) {
    [, dia, mes, anio] = m;
  } else if ((m = texto.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) {
    [, anio, mes, dia] = m;
  } else {
    return null;
  }
  const fecha = new Date(Number(anio), Number(mes) - 1, Number(dia));
  if (fecha.getDate() !== Number(dia) || fecha.getMonth() !== Number(mes) - 1) return null;
  return fecha;
}

function formatearFechaDMY(fecha) {
  const dd = String(fecha.getDate()).padStart(2, '0');
  const mm = String(fecha.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${fecha.getFullYear()}`;
}

function validarFechaVencimientoReposicion(valor) {
  const fecha = parsearFechaVencimiento(valor);
  if (!fecha) return 'Fecha inválida. Elígela en el calendario (DD/MM/AAAA)';

  const ahora = new Date();
  const hoy = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
  if (fecha < hoy) return 'La fecha de vencimiento no puede ser anterior a hoy';

  const limite = new Date(hoy.getFullYear() + MAX_ANIOS_VENCIMIENTO, hoy.getMonth(), hoy.getDate());
  if (fecha > limite) return `La fecha de vencimiento es demasiado lejana (máximo ${MAX_ANIOS_VENCIMIENTO} años)`;

  return null;
}

// ─── Validación de movimientos ───
function validarMovimientoStock({ tipoMovimiento, cantidad, proveedorId, fechaVencimiento, localDestino, valorUnitario, local, requiereVencimiento = true }) {
  const errores = {};

  if (!TIPOS_MOVIMIENTO_STOCK.includes(tipoMovimiento)) {
    errores.tipoMovimiento = 'Selecciona un tipo de movimiento válido';
  }

  const cant = Number(cantidad);
  if (esVacio(cantidad) || Number.isNaN(cant) || cant <= 0) {
    errores.cantidad = 'Ingresa una cantidad válida (mayor que 0)';
  }

  if (tipoMovimiento === 'reposicion') {
    if (!proveedorId) errores.proveedorId = 'Selecciona un proveedor';
    if (!requiereVencimiento) {
      // Producto que no vence (lápices, cepillos, etc.): no se pide fecha
    } else if (!fechaVencimiento) {
      errores.fechaVencimiento = 'La fecha de vencimiento es obligatoria';
    } else {
      const errorFecha = validarFechaVencimientoReposicion(fechaVencimiento);
      if (errorFecha) errores.fechaVencimiento = errorFecha;
    }
    if (esVacio(valorUnitario) || Number.isNaN(Number(valorUnitario)) || Number(valorUnitario) <= 0) {
      errores.valorUnitario = 'No se pudo calcular el costo unitario — revisa la cantidad y el costo total';
    }
  }

  if (tipoMovimiento === 'transferencia') {
    if (!localDestino) errores.localDestino = 'Selecciona un local de destino';
    else if (localDestino === local) errores.localDestino = 'El local de destino debe ser distinto al local actual';
    if (esVacio(valorUnitario) || Number.isNaN(Number(valorUnitario)) || Number(valorUnitario) <= 0) {
      errores.valorUnitario = 'No se pudo calcular el costo unitario — revisa la cantidad y el costo total';
    }
  }

  if (Object.keys(errores).length > 0) {
    const err = new Error('Datos de movimiento de stock inválidos');
    err.errores = errores;
    throw err;
  }
}

// ─── Registrar movimiento de stock ───
export async function registrarMovimientoStock(datos) {
  const {
    local, idProducto, tipoMovimiento, cantidad,
    proveedorId, fechaVencimiento, localDestino, valorUnitario, usuario, requiereVencimiento = true,
    unidadBase,
  } = datos;

  validarMovimientoStock(datos);

  const cant = Number(cantidad);

  if (tipoMovimiento === 'transferencia') {
    return transferirProductoEntreLocales(idProducto, local, localDestino, cant, { usuario, valorUnitario, requiereVencimiento });
  }

  return ejecutarMovimientoLocalConHistorial({
    local,
    idProducto,
    cantidad: cant,
    tipoMovimiento,
    usuario,
    requiereVencimiento,
    unidadBase,
    idProveedor: tipoMovimiento === 'reposicion' ? proveedorId : null,
    valorUnitario: tipoMovimiento === 'reposicion' ? valorUnitario : null,
    fechaVencimiento: tipoMovimiento === 'reposicion' && requiereVencimiento
      ? formatearFechaDMY(parsearFechaVencimiento(fechaVencimiento))
      : null,
  });
}