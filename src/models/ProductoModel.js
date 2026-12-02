// ─── Modelo de producto global ───────────────────────────────────────────────
export class ProductoModel {
  constructor({
    id            = null,
    nombre        = '',
    categoria     = '',
    codigoBarra   = '',
    unidadMedida  = 'unidad',
    imagenUrl     = '',
    imagenPath    = '',
    contenidoPorUnidad = 0,
    unidadContenido    = null,
    vence         = true,
    creadoEn      = null,
    actualizadoEn = null,
  }) {
    this.id            = id;
    this.nombre         = nombre.trim();
    this.categoria      = categoria;
    this.codigoBarra    = codigoBarra.trim();
    this.unidadMedida   = unidadMedida;
    this.imagenUrl      = imagenUrl;
    this.imagenPath     = imagenPath;
    this.vence          = vence !== false;
    this.contenidoPorUnidad = Number(contenidoPorUnidad) || 0;
    this.unidadContenido    = this.contenidoPorUnidad > 0 ? (unidadContenido ?? null) : null;
    this.creadoEn       = creadoEn ?? new Date().toISOString();
    this.actualizadoEn  = new Date().toISOString();
  }

  // ─── Firebase ──────────────────────────────────────────────────────────────
  toFirebase() {
    return {
      nombre:        this.nombre,
      categoria:     this.categoria,
      codigoBarra:   this.codigoBarra,
      unidadMedida:  this.unidadMedida,
      imagenUrl:     this.imagenUrl,
      imagenPath:    this.imagenPath,
      vence:         this.vence,
      contenidoPorUnidad: this.contenidoPorUnidad,
      unidadContenido:    this.unidadContenido,
      creadoEn:      this.creadoEn,
      actualizadoEn: this.actualizadoEn,
    };
  }

  static fromFirebase(firebaseKey, data) {
    return new ProductoModel({
      id:            firebaseKey,
      nombre:        data.nombre        ?? '',
      categoria:     data.categoria     ?? '',
      codigoBarra:   data.codigoBarra   ?? '',
      unidadMedida:  data.unidadMedida  ?? 'unidad',
      imagenUrl:     data.imagenUrl     ?? '',
      imagenPath:    data.imagenPath    ?? '',
      vence:         data.vence !== false,
      contenidoPorUnidad: data.contenidoPorUnidad ?? 0,
      unidadContenido:    data.unidadContenido    ?? null,
      creadoEn:      data.creadoEn      ?? null,
      actualizadoEn: data.actualizadoEn ?? null,
    });
  }
}