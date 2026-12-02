import {
  unidadBaseDesdeUnidadMedida, convertirACantidadBase, stockParaIngrediente, contenidoParaIngrediente, contenidoIncompatible,
} from './UnidadesMedidaModel';

// ─── Model: Asignación de receta global a un local ─────────────────────────

// ─── Forma base para el formulario, a partir de una receta global ─────────
export function crearAsignacionVacia(recetaGlobal) {
  return {
    idRecetaGlobal: recetaGlobal.id,
    precioVenta: '',
    activo: false,
    ingredientes: (recetaGlobal.ingredientes ?? []).map(ing => ({
      idIngredienteGlobal: ing.id,
      idProductoLocal: '',
    })),
  };
}

export function clonarAsignacionParaEditar(asignacion, recetaGlobal) {
  const ingredientesExistentes = new Map(
    (asignacion.ingredientes ?? []).map(i => [i.idIngredienteGlobal, i.idProductoLocal])
  );
  return {
    idRecetaGlobal: recetaGlobal.id,
    precioVenta: String(asignacion.precioVenta ?? ''),
    activo: Boolean(asignacion.activo),
    ingredientes: (recetaGlobal.ingredientes ?? []).map(ing => ({
      idIngredienteGlobal: ing.id,
      idProductoLocal: ingredientesExistentes.get(ing.id) ?? '',
    })),
  };
}

// ─── Validación ──────────────────────────────────────────────────────────
export function validarAsignacion(asignacion) {
  const errores = {};

  const precio = Number(asignacion.precioVenta);
  if (asignacion.precioVenta === '' || asignacion.precioVenta === null || asignacion.precioVenta === undefined) {
    errores.precioVenta = 'El precio de venta es obligatorio';
  } else if (Number.isNaN(precio) || precio <= 0) {
    errores.precioVenta = 'El precio debe ser mayor que cero';
  }

  const ingredientes = asignacion.ingredientes ?? [];
  const erroresIngredientes = [];
  ingredientes.forEach((ing, index) => {
    if (!ing.idProductoLocal) {
      erroresIngredientes[index] = 'Selecciona un producto del inventario para este ingrediente';
    }
  });
  if (erroresIngredientes.some(Boolean)) {
    errores.ingredientesDetalle = erroresIngredientes;
  }

  return errores;
}

export function esAsignacionValida(errores) {
  return Object.keys(errores).length === 0;
}

// ─── Normalización para comparar nombres (minúsculas, sin tildes) ──────────
function normalizar(texto) {
  return (texto ?? '')
    .toString()
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

// ─── Filtrado de productos por ingrediente ──────────────────────────────
export function filtrarProductosPorIngrediente(productos, nombreIngrediente) {
  const termino = normalizar(nombreIngrediente);
  if (!termino) return productos;

  const palabrasTermino = termino.split(/\s+/).filter((p) => p.length >= 3);

  return productos.filter((p) => {
    const nombreProducto = normalizar(p.nombre);
    if (nombreProducto.includes(termino)) return true;
    return palabrasTermino.some((palabra) => nombreProducto.includes(palabra));
  });
}

// ─── Productos disponibles para el dropdown de UN ingrediente ──────────────
export function productosDisponiblesParaIngrediente(productos, ingrediente, asignacion) {
  const productosDeReceta = productos.filter((p) => p.usoReceta === true && p.activo !== false);

  const idsUsadosEnOtros = new Set(
    (asignacion.ingredientes ?? [])
      .filter((a) => a.idIngredienteGlobal !== ingrediente.id && a.idProductoLocal)
      .map((a) => a.idProductoLocal)
  );

  // Se excluyen productos cuyo contenido está en g si el ingrediente pide ml (y al revés)
  const noUsados = productosDeReceta.filter(
    (p) => !idsUsadosEnOtros.has(p.id) && !contenidoIncompatible(p, ingrediente.unidadMedida),
  );
  const filtradosPorNombre = filtrarProductosPorIngrediente(noUsados, ingrediente.nombre);

  return filtradosPorNombre.length > 0 ? filtradosPorNombre : noUsados;
}

// ─── Cantidad de un ingrediente en unidad base ──────────────────────────────
export function cantidadIngredienteEnBase(cantidad, unidadMedida) {
  if (unidadMedida === 'kilogramos' || unidadMedida === 'litros') {
    return convertirACantidadBase(cantidad, unidadBaseDesdeUnidadMedida(unidadMedida));
  }
  return Number(cantidad) || 0;
}

// ─── Estimación de producción según el stock actual ─────────────────────────
export function calcularProduccionEstimada(recetaGlobal, asignacion, productosLocal) {
  const ingredientes = recetaGlobal?.ingredientes ?? [];

  if (!asignacion || ingredientes.length === 0) {
    return { cantidadPreparable: 0, ingredienteLimitante: null, detalle: [], incompleta: false, faltantes: [] };
  }

  const productosPorId = new Map(productosLocal.map((p) => [p.id, p]));

  const detalle = ingredientes.map((ing) => {
    const asignado = (asignacion.ingredientes ?? []).find((a) => a.idIngredienteGlobal === ing.id);
    const productoAsignado = asignado ? productosPorId.get(asignado.idProductoLocal) : null;
    // Un producto desactivado (activo:false) se trata como desasignado: la receta queda incompleta.
    const desactivado = !!productoAsignado && productoAsignado.activo === false;
    const producto = desactivado ? null : productoAsignado;
    const cantidadRequerida = Number(ing.cantidad) || 0;
    const cantidadRequeridaBase = cantidadIngredienteEnBase(cantidadRequerida, ing.unidadMedida);
    // Producto por unidad con contenido (ej: bolsa de 1 kg): si el ingrediente pide g/ml, el stock se compara en g/ml;
    // si lo pide por unidad (ej: promo con 1 bebida), se usan las unidades enteras
    const incompatible = !!producto && contenidoIncompatible(producto, ing.unidadMedida);
    const stockDisponible = producto ? stockParaIngrediente(producto, ing.unidadMedida) : 0;
    const unidadesPosibles = (!producto || incompatible || cantidadRequeridaBase <= 0)
      ? 0
      : Math.floor(stockDisponible / cantidadRequeridaBase);

    return {
      idIngrediente: ing.id,
      nombreIngrediente: ing.nombre,
      nombreProducto: producto?.nombre ?? null,
      productoDesactivado: desactivado,
      nombreProductoDesactivado: desactivado ? (productoAsignado.nombre ?? null) : null,
      sinAsignar: !producto,
      cantidadRequerida,
      cantidadRequeridaBase,
      unidadMedida: ing.unidadMedida,
      stockDisponible,
      contenidoPorUnidad: producto ? contenidoParaIngrediente(producto, ing.unidadMedida) : 0,
      incompatible,
      unidadesPosibles,
    };
  });

  const ingredienteLimitante = detalle.reduce(
    (min, item) => (item.unidadesPosibles < min.unidadesPosibles ? item : min),
    detalle[0]
  );

  return {
    cantidadPreparable: ingredienteLimitante.unidadesPosibles,
    ingredienteLimitante,
    detalle,
    incompleta: detalle.some((d) => d.sinAsignar),
    faltantes: detalle.filter((d) => d.sinAsignar),
  };
}
// ─── Resumen de las recetas de un local (para el dashboard) ─────────────────
export function resumirRecetasLocal(recetasConEstado, productosLocal) {
  const asignadas = (recetasConEstado ?? []).filter((r) => r.asignacion);

  const recetas = asignadas.map(({ receta, asignacion }) => {
    const estimacion = calcularProduccionEstimada(receta, asignacion, productosLocal ?? []);
    const lim = estimacion.ingredienteLimitante;
    return {
      id: receta.id,
      nombre: receta.nombre,
      activa: Boolean(asignacion.activo),
      preparables: estimacion.cantidadPreparable,
      limitante: lim
        ? { nombreIngrediente: lim.nombreIngrediente, nombreProducto: lim.nombreProducto, sinAsignar: lim.sinAsignar }
        : null,
      incompleta: estimacion.incompleta,
      faltantes: estimacion.faltantes.map((d) => ({
        nombreIngrediente: d.nombreIngrediente,
        desactivado: d.productoDesactivado,
        nombreProducto: d.nombreProductoDesactivado,
      })),
    };
  }).sort((a, b) =>
    (Number(b.activa) - Number(a.activa))
    || (a.preparables - b.preparables)
    || a.nombre.localeCompare(b.nombre, 'es'));

  const conteo = new Map();
  asignadas.forEach(({ receta }) => {
    const vistos = new Set();
    (receta.ingredientes ?? []).forEach((ing) => {
      const clave = normalizar(ing.nombre);
      if (!clave || vistos.has(clave)) return;
      vistos.add(clave);
      const actual = conteo.get(clave) ?? { nombre: String(ing.nombre).trim(), recetas: 0 };
      actual.recetas += 1;
      conteo.set(clave, actual);
    });
  });
  const ranking = [...conteo.values()]
    .sort((a, b) => (b.recetas - a.recetas) || a.nombre.localeCompare(b.nombre, 'es'))
    .slice(0, 5);

  const activas = recetas.filter((r) => r.activa).length;
  return {
    total: asignadas.length,
    activas,
    inactivas: asignadas.length - activas,
    sinAsignar: (recetasConEstado ?? []).length - asignadas.length,
    preparables: recetas.filter((r) => r.activa && r.preparables > 0).length,
    incompletas: recetas.filter((r) => r.activa && r.incompleta).length,
    recetas,
    ingredienteClave: ranking[0] && ranking[0].recetas >= 2
      ? { nombre: ranking[0].nombre, recetas: ranking[0].recetas, de: asignadas.length }
      : null,
    ranking,
  };
}