// ─── Stock de los pedidos web (página de clientes de Comida Rápida) ─────────
// El stock se descuenta cuando la caja recibe el pedido, dentro de la MISMA transacción que cambia
// su estado: o se hacen las dos cosas o ninguna, y un pedido no puede descontar dos veces.
import { doc } from 'firebase/firestore';
import { db } from '../firebase';
import { resolverRecetaVenta, crearLineaReceta, consumoTotalPorProducto } from '../models/VentaModel';
import { contenidoEfectivo, contenidoIncompatible, redondear } from '../models/UnidadesMedidaModel';

const LOCAL = 'comidaRapida';

const refProducto = (id) => doc(db, 'locales', LOCAL, 'productos', id);

// Los datos del pedido los escribe la página de clientes: no se confía en su forma.
const idValido = (id) => id !== '' && !id.includes('/') && id !== '.' && id !== '..';
const unidadesDe = (item) => Math.max(1, Math.floor(Number(item.cantidad) || 1));

// Solo LEE (Firestore exige todas las lecturas antes de la primera escritura). Devuelve:
//   descuentos   → [{ id, nombre, disponible, pedido }] productos del inventario que consume el pedido
//   faltantes    → los descuentos cuyo stock no alcanza
//   sinDescuento → nombres que no se pudieron relacionar con el inventario
export async function prepararDescuentoPedido(tx, pedido) {
  const items = pedido.productos || pedido.items || [];
  const sinDescuento = new Set();
  const locales = new Map();   // id → datos de locales/comidaRapida/productos (null si no existe)
  const globales = new Map();

  const leerProducto = async (id) => {
    if (locales.has(id)) return;
    const [local, global] = await Promise.all([tx.get(refProducto(id)), tx.get(doc(db, 'productos', id))]);
    locales.set(id, local.exists() ? local.data() : null);
    globales.set(id, global.exists() ? global.data() : null);
  };
  const productoDe = (id) => {
    const local = locales.get(id);
    if (!local) return null;
    const global = globales.get(id);
    return {
      id,
      nombre: global?.nombre ?? id,
      unidadMedida: global?.unidadMedida ?? 'unidad',
      usoReceta: local.usoReceta ?? false,
      ...contenidoEfectivo(global, local),
    };
  };

  const lineas = [];
  for (const item of items) {
    const id = String(item.id ?? '').trim();
    const nombre = item.nombre || item.producto || 'Producto';
    if (!idValido(id)) { sinDescuento.add(nombre); continue; }

    const [receta, asignacion] = await Promise.all([
      tx.get(doc(db, 'recetas', id)),
      tx.get(doc(db, 'locales', LOCAL, 'recetas', id)),
    ]);

    if (receta.exists() && asignacion.exists()) {
      // El plato pudo desactivarse después de la compra: igual se prepara y consume stock.
      const vendible = resolverRecetaVenta({
        receta: { ...receta.data(), id },
        asignacion: { ...asignacion.data(), activo: true },
      });
      const quitados = item.sinIngredientes || [];
      const usados = vendible.ingredientes.filter((ing) => !quitados.includes(ing.nombre));
      for (const ing of usados) {
        if (ing.idProducto) await leerProducto(ing.idProducto);
      }
      const descontables = usados.filter((ing) => {
        const producto = ing.idProducto ? productoDe(ing.idProducto) : null;
        const sirve = producto && !contenidoIncompatible(producto, ing.unidadMedida);
        if (!sirve) sinDescuento.add(`${ing.nombre} (${vendible.nombre})`);
        return sirve;
      });
      const productos = descontables.map((ing) => productoDe(ing.idProducto));
      lineas.push({ ...crearLineaReceta({ ...vendible, ingredientes: descontables }, productos), cantidad: unidadesDe(item) });
      continue;
    }

    await leerProducto(id);
    const producto = productoDe(id);
    if (producto) lineas.push({ id, nombre: producto.nombre, cantidad: unidadesDe(item) });
    else sinDescuento.add(nombre);
  }

  const descuentos = [...consumoTotalPorProducto(lineas)].map(([id, { nombre, pedido: cantidad }]) => ({
    id, nombre, disponible: redondear(locales.get(id).stockActual), pedido: cantidad,
  }));
  return {
    descuentos,
    faltantes: descuentos.filter((d) => d.disponible < d.pedido),
    sinDescuento: [...sinDescuento],
  };
}

// Solo ESCRIBE. Si el stock no alcanza queda en 0 (nunca negativo).
// Devuelve lo descontado, para dejarlo registrado en el historial del pedido.
export function aplicarDescuentoPedido(tx, descuentos) {
  const actualizadoEn = new Date().toISOString();
  return descuentos.map(({ id, nombre, disponible, pedido }) => {
    const stockActual = Math.max(0, redondear(disponible - pedido));
    tx.update(refProducto(id), { stockActual, actualizadoEn });
    return { idProducto: id, nombre, cantidad: redondear(Math.max(0, disponible) - stockActual) };
  });
}

export function describirFaltantes(faltantes) {
  const numero = (n) => Number(n).toLocaleString('es-CL', { maximumFractionDigits: 2 });
  return faltantes.map((f) => `${f.nombre} (hay ${numero(f.disponible)}, se necesita ${numero(f.pedido)})`).join(', ');
}

// ─── Venta del pedido web ────────────────────────────────────────────────────
// Se guarda en `ventas` igual que una venta de mostrador, para que sume en los reportes y en la caja.
const metodoPagoVenta = (pedido) => {
  const metodo = String(pedido.pago?.metodo || pedido.metodoPago || '').toLowerCase();
  if (metodo.includes('efectivo')) return 'Efectivo';
  if (metodo.includes('transfer')) return 'Transferencia';
  return 'Débito'; // la página ofrece "tarjeta", que se paga con la máquina
};

// La caja abierta de este cajero en este equipo, la misma que usa el punto de venta (null si está cerrada).
function cajaAbiertaDe(usuario) {
  try {
    const cajas = JSON.parse(localStorage.getItem('cajas')) || [];
    return cajas.find((caja) => caja.local === LOCAL && caja.usuario === usuario && caja.estado !== 'cerrada')?.id ?? null;
  } catch {
    return null;
  }
}

// Solo ESCRIBE. El id sale del pedido: un mismo pedido nunca genera dos ventas.
export function guardarVentaPedido(tx, idPedido, pedido, cajero) {
  const usuario = cajero?.nombre || 'cajero';
  const productos = (pedido.productos || pedido.items || []).map((item) => ({
    id: String(item.id ?? ''),
    nombre: item.nombre || item.producto || 'Producto',
    precio: Number(item.precioUnitario ?? item.precio) || 0,
    cantidad: unidadesDe(item),
    ...(item.sinIngredientes?.length ? { sinIngredientes: item.sinIngredientes } : {}),
  }));
  const costoDelivery = Number(pedido.delivery ?? pedido.entrega?.costoDelivery) || 0;
  const total = Number(pedido.total || pedido.montoTotal)
    || productos.reduce((suma, p) => suma + p.precio * p.cantidad, 0) + costoDelivery;
  const metodoPago = metodoPagoVenta(pedido);
  const efectivo = Number(pedido.pago?.montoEfectivo ?? pedido.montoEfectivo) || 0;
  const montoPagado = metodoPago === 'Efectivo' ? Math.max(efectivo, total) : total;

  const venta = {
    id: `web-${idPedido}`,
    cajaId: cajaAbiertaDe(usuario),
    local: LOCAL,
    localNombre: 'Comida Rápida',
    usuario,
    usuarioNombre: [cajero?.nombre, cajero?.apellido].filter(Boolean).join(' ') || usuario,
    nombreUsuario: cajero?.nombre || '',
    apellidoUsuario: cajero?.apellido || '',
    productos,
    costoDelivery,
    total,
    metodoPago,
    montoPagado,
    vuelto: montoPagado - total,
    fecha: new Date().toISOString(),
    tipo: 'venta',
    origen: 'web',
    pedidoId: idPedido,
    codigoPedido: pedido.codigoPedido || pedido.codigo || '',
  };
  tx.set(doc(db, 'ventas', venta.id), venta);
  return venta;
}
