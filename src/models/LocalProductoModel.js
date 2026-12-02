
// ─── Modelo de producto en local ─────────────────────────────────────────────
export class LocalProductoModel {
  constructor({
    idProducto    = null,
    stockActual   = 0,
    stockMinimo   = 0,
    precioVenta   = 0,
    activo        = true,
    oferta        = 0,
    ofertaActiva  = false,
    usoReceta     = false,
    venta         = true,
    idsProveedores = [],
    creadoEn      = null,
    actualizadoEn = null,
  } = {}) {
    this.idProducto    = idProducto;
    this.stockActual   = Number(stockActual) || 0;
    this.stockMinimo   = Number(stockMinimo) || 0;
    this.precioVenta   = Number(precioVenta) || 0;
    this.activo        = activo;
    this.oferta        = Number(oferta) || 0;
    this.ofertaActiva  = Boolean(ofertaActiva);
    this.usoReceta     = Boolean(usoReceta);
    this.venta         = Boolean(venta);
    this.idsProveedores = Array.isArray(idsProveedores) ? idsProveedores : null;
    this.creadoEn      = creadoEn ?? new Date().toISOString();
    this.actualizadoEn = new Date().toISOString();
  }

  // ─── Firebase ──────────────────────────────────────────────────────────────
  toFirebase() {
    return {
      stockActual:   this.stockActual,
      stockMinimo:   this.stockMinimo,
      precioVenta:   this.precioVenta,
      activo:        this.activo,
      oferta:        this.oferta,
      ofertaActiva:  this.ofertaActiva,
      usoReceta:     this.usoReceta,
      venta:         this.venta,
      idsProveedores: this.idsProveedores ?? [],
      creadoEn:      this.creadoEn,
      actualizadoEn: this.actualizadoEn,
    };
  }

  static fromFirebase(idProducto, data = {}) {
    return new LocalProductoModel({
      idProducto,
      stockActual:   data.stockActual   ?? 0,
      stockMinimo:   data.stockMinimo   ?? 0,
      precioVenta:   data.precioVenta   ?? 0,
      activo:        data.activo        ?? true,
      oferta:        data.oferta        ?? 0,
      ofertaActiva:  data.ofertaActiva  ?? false,
      usoReceta:     data.usoReceta     ?? false,
      venta:         data.venta         ?? !(data.usoReceta ?? false),
      idsProveedores: Array.isArray(data.idsProveedores) ? data.idsProveedores : null,
      creadoEn:      data.creadoEn      ?? null,
      actualizadoEn: data.actualizadoEn ?? null,
    });
  }
}