import { normalizarRol } from './authModel';

// ─── Modelo de empleado ──────────────────────────────────────────────────────
export class EmpleadoModel {
  // ─── Constructor ───────────────────────────────────────────────────────────
  constructor({
    id                 = null,
    nombre             = '',
    apellido           = '',
    rut                = '',
    rol                = 'cajero',
    localAsignado      = {},
    turno              = 'dia',
    telefono           = '',
    email              = '',
    fechaIngreso       = null,
    activo             = true,
    restriccionHorario = true,
    sesionActiva       = false,
    ultimaConexion     = null,
    actualizadoEn      = null,
    patente            = '',
    colorAuto          = '',
    marcaAuto          = '',
    fotoPerfilUrl      = '',
    fotoPerfilPath     = '',
    tiempoExtra        = null,
  }) {
    this.id                = id;
    this.nombre            = nombre.trim();
    this.apellido          = apellido.trim();
    this.rut               = rut.trim();
    this.rol               = rol;
    this.localAsignado     = (localAsignado && typeof localAsignado === 'object' && !Array.isArray(localAsignado))
      ? localAsignado
      : {};
    this.turno             = turno;
    this.telefono          = telefono.trim();
    this.email             = email.trim().toLowerCase();
    this.fechaIngreso      = fechaIngreso ?? new Date().toISOString().split('T')[0];
    this.activo            = activo;
    this.restriccionHorario = restriccionHorario;
    this.sesionActiva      = sesionActiva;
    this.ultimaConexion    = ultimaConexion ?? null;

    this.patente   = rol === 'delivery' ? patente.trim().toUpperCase() : '';
    this.colorAuto = rol === 'delivery' ? colorAuto.trim() : '';
    this.marcaAuto = rol === 'delivery' ? marcaAuto.trim() : '';
    this.fotoPerfilUrl = fotoPerfilUrl;
    this.fotoPerfilPath = fotoPerfilPath;
    this.tiempoExtra = tiempoExtra; // solo lectura: lo escribe TurnoControl, por eso no va en toFirebase

    this.actualizadoEn     = new Date().toISOString();
  }

  // ─── Helpers ───────────────────────────────────────────────────────────────
  esDelivery() {
    return this.rol === 'delivery';
  }

  getNombreCompleto() {
    return [this.nombre, this.apellido].filter(Boolean).join(' ');
  }

  getLocalesAsignados() {
    return Object.entries(this.localAsignado)
      .filter(([, asignado]) => asignado === true)
      .map(([nombre]) => nombre);
  }

  // ─── Firebase ──────────────────────────────────────────────────────────────
  toFirebase() {
    return {
      nombre:             this.nombre,
      apellido:           this.apellido,
      rut:                this.rut,
      user:               this.getNombreCompleto(),
      rol:                this.rol,
      localAsignado:      this.localAsignado,
      turno:              this.turno,
      telefono:           this.telefono,
      email:              this.email,
      fechaIngreso:       this.fechaIngreso,
      activo:             this.activo,
      restriccionHorario: this.restriccionHorario,
      sesionActiva:       this.sesionActiva,
      ultimaConexion:     this.ultimaConexion,
      actualizadoEn:      this.actualizadoEn,
      patente:            this.patente,
      colorAuto:          this.colorAuto,
      marcaAuto:          this.marcaAuto,
      fotoPerfilUrl:      this.fotoPerfilUrl,
      fotoPerfilPath:     this.fotoPerfilPath,
    };
  }

  static fromFirebase(firebaseKey, data) {
    return new EmpleadoModel({
      id:                firebaseKey,
      nombre:            data.nombre             ?? '',
      apellido:          data.apellido           ?? '',
      rut:               data.rut                ?? '',
      rol:               normalizarRol(data.rol ?? 'cajero'),
      localAsignado:     data.localAsignado       ?? {},
      turno:             data.turno               ?? 'dia',
      telefono:          data.telefono            ?? '',
      email:             data.email || (String(data.user || '').includes('@') ? data.user : ''),
      fechaIngreso:      data.fechaIngreso        ?? null,
      activo:            data.activo              ?? true,
      restriccionHorario: data.restriccionHorario ?? true,
      sesionActiva:      data.sesionActiva        ?? false,
      ultimaConexion:    data.ultimaConexion       ?? null,
      actualizadoEn:     data.actualizadoEn        ?? null,
      patente:           data.patente             ?? '',
      colorAuto:         data.colorAuto           ?? '',
      marcaAuto:         data.marcaAuto           ?? '',
      fotoPerfilUrl:     data.fotoPerfilUrl       ?? '',
      fotoPerfilPath:    data.fotoPerfilPath      ?? '',
      tiempoExtra:       data.tiempoExtra         ?? null,
    });
  }
}