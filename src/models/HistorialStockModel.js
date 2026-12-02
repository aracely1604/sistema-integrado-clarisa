
// ─── Tipos de movimiento ─────────────────────────────────────────────────────
export const TIPOS_MOVIMIENTO_STOCK = ['reposicion', 'transferencia', 'devolucion'];

export const TIPOS_MOVIMIENTO_HISTORIAL = [...TIPOS_MOVIMIENTO_STOCK, 'merma'];

// ─── Modelo de movimiento de stock ───────────────────────────────────────────
export class HistorialStockModel {
  constructor({
    id               = null,
    fecha            = null,
    local            = '',
    idProducto       = '',
    tipoMovimiento   = 'reposicion',
    cantidad         = 0,
    stockAnterior    = 0,
    stockNuevo       = 0,
    usuario          = null,
    idProveedor      = null,
    localRelacionado = null,
    valorUnitario    = null,
    valorTotal       = null,
    fechaVencimiento = null,
  } = {}) {
    this.id               = id;
    this.fecha             = fecha;
    this.local             = local;
    this.idProducto        = idProducto;
    this.tipoMovimiento    = tipoMovimiento;
    this.cantidad          = Number(cantidad) || 0;
    this.stockAnterior     = Number(stockAnterior) || 0;
    this.stockNuevo        = Number(stockNuevo) || 0;
    this.usuario           = usuario ?? null;
    this.idProveedor       = idProveedor ?? null;
    this.localRelacionado  = localRelacionado ?? null;
    this.valorUnitario     = esVacio(valorUnitario) ? null : Number(valorUnitario);
    this.valorTotal        = esVacio(valorTotal) ? null : Number(valorTotal);
    this.fechaVencimiento  = fechaVencimiento ?? null;
  }

  // ─── Firebase ──────────────────────────────────────────────────────────────
  toFirebase() {
    return {
      fecha:            this.fecha,
      local:            this.local,
      idProducto:       this.idProducto,
      tipoMovimiento:   this.tipoMovimiento,
      cantidad:         this.cantidad,
      stockAnterior:    this.stockAnterior,
      stockNuevo:       this.stockNuevo,
      usuario:          this.usuario,
      idProveedor:      this.idProveedor,
      localRelacionado: this.localRelacionado,
      valorUnitario:    this.valorUnitario,
      valorTotal:       this.valorTotal,
      fechaVencimiento: this.fechaVencimiento,
    };
  }

  static fromFirebase(id, data = {}) {
    return new HistorialStockModel({
      id,
      fecha:            data.fecha            ?? null,
      local:            data.local            ?? '',
      idProducto:       data.idProducto       ?? '',
      tipoMovimiento:   data.tipoMovimiento   ?? 'reposicion',
      cantidad:         data.cantidad         ?? 0,
      stockAnterior:    data.stockAnterior    ?? 0,
      stockNuevo:       data.stockNuevo       ?? 0,
      usuario:          data.usuario          ?? null,
      idProveedor:      data.idProveedor      ?? null,
      localRelacionado: data.localRelacionado ?? null,
      valorUnitario:    data.valorUnitario    ?? null,
      valorTotal:       data.valorTotal       ?? null,
      fechaVencimiento: data.fechaVencimiento ?? null,
    });
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
function esVacio(valor) {
  return valor === null || valor === undefined || valor === '';
}