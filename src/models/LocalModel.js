import { doc, collection } from 'firebase/firestore';
import { db } from '../firebase';

// ─── Constantes ──────────────────────────────────────────────────────────────
const NODO_LOCALES = 'locales';

export const NODO_PROVEEDOR = 'proveedor';

export const TIPOS_TURNO = ['turnoDia', 'turnoNoche'];

export const LOCALES_VALIDOS = ['cafeteria', 'almacen', 'comidaRapida'];

export const LOCAL_POR_DEFECTO = 'comidaRapida';

export const COLECCIONES_LOCAL = ['proveedores', 'productos', 'recetas'];


// Validaciones

export function validarNombreLocal(nombre) {
  return LOCALES_VALIDOS.includes(nombre);
}

export function validarTipoTurno(tipoTurno) {
  return TIPOS_TURNO.includes(tipoTurno);
}

// Referencias de Firestore 

export function localDocRef(local) {
  return doc(db, NODO_LOCALES, local);
}

export function localesColRef() {
  return collection(db, NODO_LOCALES);
}

export function coleccionLocalRef(local, coleccion) {
  return collection(db, NODO_LOCALES, local, coleccion);
}

export function proveedoresColRef(local) {
  return coleccionLocalRef(local, 'proveedores');
}

export function proveedorAsignadoDocRef(local, id) {
  return doc(db, NODO_LOCALES, local, 'proveedores', id);
}

export function proveedorGlobalDocRef(id) {
  return doc(db, NODO_PROVEEDOR, id);
}

export function proveedorGlobalColRef() {
  return collection(db, NODO_PROVEEDOR);
}

export function productosColRef(local) {
  return coleccionLocalRef(local, 'productos');
}

export function modificacionesProductoColRef(local, idProducto) {
  return collection(db, NODO_LOCALES, local, 'productos', idProducto, 'modificaciones');
}

export function recetasColRef(local) {
  return coleccionLocalRef(local, 'recetas');
}

// Modelos

export class TurnoModel {
  constructor({ hora_inicio = '08:00', hora_fin = '16:00' } = {}) {
    this.hora_inicio = hora_inicio;
    this.hora_fin = hora_fin;
  }

  toFirebase() {
    return {
      hora_inicio: this.hora_inicio,
      hora_fin: this.hora_fin,
    };
  }

  static fromFirebase(datos = {}) {
    return new TurnoModel({
      hora_inicio: datos?.hora_inicio ?? '08:00',
      hora_fin: datos?.hora_fin ?? '16:00',
    });
  }

  static horaAMinutos(horaStr) {
    const [h, m] = (horaStr ?? '00:00').split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  }

  static minutosAHora(minutos) {
    const m = ((minutos % 1440) + 1440) % 1440;
    const hh = Math.floor(m / 60);
    const mm = m % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  static calcularHoraFin(horaInicio, duracionHoras) {
    const inicioMin = TurnoModel.horaAMinutos(horaInicio);
    const finMin = inicioMin + Math.round(Number(duracionHoras || 0) * 60);
    return TurnoModel.minutosAHora(finMin);
  }

  inicioEnMinutos() {
    return TurnoModel.horaAMinutos(this.hora_inicio);
  }

  finEnMinutos() {
    return TurnoModel.horaAMinutos(this.hora_fin);
  }

  duracionHoras() {
    const diff = (this.finEnMinutos() - this.inicioEnMinutos() + 1440) % 1440;
    return diff === 0 ? 24 : diff / 60;
  }

  cruzaMedianoche() {
    return this.finEnMinutos() <= this.inicioEnMinutos();
  }
}

export class LocalModel {
  constructor({
    nombre = '',
    turnoDia = new TurnoModel({ hora_inicio: '08:00', hora_fin: '16:00' }),
    turnoNoche = new TurnoModel({ hora_inicio: '16:00', hora_fin: '00:00' }),
  } = {}) {
    this.nombre = nombre;
    this.turnoDia = turnoDia;
    this.turnoNoche = turnoNoche;
  }

  getTurno(tipo) {
    return tipo === 'turnoNoche' ? this.turnoNoche : this.turnoDia;
  }

  toFirebase() {
    return {
      turnoDia: this.turnoDia.toFirebase(),
      turnoNoche: this.turnoNoche.toFirebase(),
    };
  }

  static fromFirebase(nombre, datos = {}) {
    return new LocalModel({
      nombre,
      turnoDia: TurnoModel.fromFirebase(datos?.turnoDia),
      turnoNoche: TurnoModel.fromFirebase(datos?.turnoNoche),
    });
  }
}