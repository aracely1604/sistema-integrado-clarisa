import { cantidadIngredienteEnBase } from './RecetaLocalModel';
import {
  stockParaIngrediente, contenidoParaIngrediente, contenidoIncompatible, convertirConsumoAStock, redondear,
} from './UnidadesMedidaModel';

export const cantidadADescontar = (linea) => (
  linea.esGranel ? Number(linea.cantidadBase) || 0 : (Number(linea.cantidad) || 1)
);

// ─── Recetas vendibles ──────────────────────────────────────────────────────

export function resolverRecetaVenta({ receta, asignacion }) {
  if (!receta || !asignacion || asignacion.activo !== true) return null;

  return {
    id: receta.id,
    nombre: receta.nombre,
    precio: Number(asignacion.precioVenta) || 0,
    imagenUrl: receta.imagenUrl || '',
    ingredientes: (receta.ingredientes ?? []).map((ing) => ({
      id: ing.id,
      nombre: ing.nombre,
      cantidad: ing.cantidad,
      unidadMedida: ing.unidadMedida,
      cantidadBase: cantidadIngredienteEnBase(ing.cantidad, ing.unidadMedida),
      idProducto: (asignacion.ingredientes ?? [])
        .find((a) => a.idIngredienteGlobal === ing.id)?.idProductoLocal || '',
    })),
  };
}

export function estadoReceta(receta, productos) {
  const porId = new Map((productos ?? []).map((p) => [p.id, p]));
  const ingredientes = receta?.ingredientes ?? [];

  const sinConfigurar = ingredientes
    .filter((ing) => !ing.idProducto || !porId.has(ing.idProducto))
    .map((ing) => ing.nombre);

  if (ingredientes.length === 0 || sinConfigurar.length > 0) {
    return { configurada: false, sinConfigurar, preparables: 0 };
  }

  const preparables = Math.min(...ingredientes.map((ing) => {
    const producto = porId.get(ing.idProducto);
    if (ing.cantidadBase <= 0 || contenidoIncompatible(producto, ing.unidadMedida)) return 0;
    return Math.floor(stockParaIngrediente(producto, ing.unidadMedida) / ing.cantidadBase);
  }));

  return { configurada: true, sinConfigurar: [], preparables };
}

export function crearLineaReceta(receta, productos) {
  const porId = new Map((productos ?? []).map((p) => [p.id, p]));
  const nombres = receta.ingredientes.map((ing) => ing.nombre);
  return {
    id: receta.id,
    nombre: receta.nombre,
    precio: receta.precio,
    cantidad: 1,
    esReceta: true,
    ingredientes: [...nombres],
    ingredientesBase: nombres,
    ingredientesReceta: receta.ingredientes.map((ing) => ({
      nombre: ing.nombre,
      idProducto: ing.idProducto,
      nombreProducto: porId.get(ing.idProducto)?.nombre ?? ing.nombre,
      cantidadBase: ing.cantidadBase,
      // g/ml que contiene cada unidad del producto (0 si se descuenta directo)
      contenidoPorUnidad: contenidoParaIngrediente(porId.get(ing.idProducto), ing.unidadMedida),
    })),
  };
}

// Si cambia la asignación de ingredientes de una receta mientras ya está en el carrito, las líneas
// se actualizan con la receta vigente (el descuento de stock usa `ingredientesReceta`).
// Se conserva lo que el cajero quitó de cada línea; un ingrediente nuevo entra incluido.
export function sincronizarRecetasDelCarrito(carrito, recetas, productos) {
  const vivas = new Map((recetas ?? []).map((r) => [r.id, r]));
  const idsProductos = new Set((productos ?? []).map((p) => p.id));
  let hayCambios = false;

  const siguiente = (carrito ?? []).map((linea) => {
    if (!linea.esReceta) return linea;
    const receta = vivas.get(linea.id);
    if (!receta) return linea;
    // Sin el catálogo cargado o con un ingrediente sin producto no se puede resolver: no se toca
    if (receta.ingredientes.some((ing) => !ing.idProducto || !idsProductos.has(ing.idProducto))) return linea;

    const vigente = crearLineaReceta(receta, productos);
    const igual = JSON.stringify(linea.ingredientesReceta) === JSON.stringify(vigente.ingredientesReceta)
      && JSON.stringify(linea.ingredientesBase) === JSON.stringify(vigente.ingredientesBase);
    if (igual) return linea;

    const baseAnterior = new Set(linea.ingredientesBase ?? []);
    const incluidosAnteriores = new Set(linea.ingredientes ?? []);
    const incluidos = vigente.ingredientesBase.filter((n) => incluidosAnteriores.has(n) || !baseAnterior.has(n));

    hayCambios = true;
    return {
      ...linea,
      ingredientesBase: vigente.ingredientesBase,
      ingredientesReceta: vigente.ingredientesReceta,
      ingredientes: incluidos.length > 0 ? incluidos : [...vigente.ingredientesBase],
    };
  });

  return hayCambios ? siguiente : carrito;
}

export function quitarIngredienteDelCarrito(carrito, indice, ingrediente) {
  const linea = carrito[indice];
  if (!linea) return carrito;
  const quedan = (linea.ingredientes || []).filter((nombre) => nombre !== ingrediente);

  if (linea.esReceta) {
    const firma = quedan.join('|');
    const unidades = Number(linea.cantidad) || 1;
    const destino = carrito.findIndex((item, i) => (
      i !== indice && item.esReceta && item.id === linea.id && item.ingredientes.join('|') === firma
    ));
    const sumarAlDestino = (item, i) => (i === destino ? { ...item, cantidad: item.cantidad + 1 } : item);

    if (unidades > 1) {
      const restante = carrito.map((item, i) => (
        i === indice ? { ...item, cantidad: item.cantidad - 1 } : sumarAlDestino(item, i)
      ));
      if (destino !== -1) return restante;
      return [
        ...restante.slice(0, indice + 1),
        { ...linea, cantidad: 1, ingredientes: quedan },
        ...restante.slice(indice + 1),
      ];
    }

    if (destino !== -1) return carrito.map(sumarAlDestino).filter((_, i) => i !== indice);
  }

  return carrito.map((item, i) => (i === indice ? { ...item, ingredientes: quedan } : item));
}

// ─── Consumo de stock ───────────────────────────────────────────────────────

export function consumosDeLinea(linea) {
  if (linea.esReceta) {
    const unidades = Number(linea.cantidad) || 1;
    const incluidos = linea.ingredientes || [];
    return (linea.ingredientesReceta || [])
      .filter((ing) => incluidos.includes(ing.nombre))
      .map((ing) => ({
        idProducto: ing.idProducto,
        nombre: ing.nombreProducto || ing.nombre,
        cantidad: convertirConsumoAStock((Number(ing.cantidadBase) || 0) * unidades, ing.contenidoPorUnidad),
      }));
  }
  return [{ idProducto: linea.id, nombre: linea.nombre, cantidad: cantidadADescontar(linea) }];
}

export function consumoTotalPorProducto(lineas) {
  const requeridos = new Map();
  for (const linea of lineas ?? []) {
    for (const c of consumosDeLinea(linea)) {
      if (!c.idProducto) throw new Error(`El producto "${c.nombre}" no tiene id.`);
      const previo = requeridos.get(c.idProducto);
      requeridos.set(c.idProducto, { nombre: c.nombre, pedido: redondear((previo?.pedido ?? 0) + c.cantidad) });
    }
  }
  return requeridos;
}

export function faltantesDeStock(lineas, productos) {
  const porId = new Map((productos ?? []).map((p) => [p.id, p]));
  return [...consumoTotalPorProducto(lineas)]
    .map(([id, { nombre, pedido }]) => ({
      id, nombre, pedido, disponible: Number(porId.get(id)?.stockActual) || 0,
    }))
    .filter((f) => f.disponible < f.pedido);
}

// ─── Lo que se guarda en `ventas` ───────────────────────────────────────────

export function lineaParaGuardar(linea) {
  const guardada = {
    id:       linea.id,
    nombre:   linea.nombre,
    precio:   Number(linea.precio) || 0,
    cantidad: Number(linea.cantidad) || 1,
  };
  if (linea.esReceta) {
    const incluidos = linea.ingredientes || [];
    const sin = (linea.ingredientesReceta || [])
      .map((ing) => ing.nombre)
      .filter((nombre) => !incluidos.includes(nombre));
    if (sin.length > 0) guardada.sinIngredientes = sin;
  }
  return guardada;
}