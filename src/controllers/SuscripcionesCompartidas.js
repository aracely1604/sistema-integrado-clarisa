import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../firebase';

// ─── Suscripciones compartidas ───────────────────────────────────────────────
// Una sola escucha de Firestore por clave, compartida entre todos los que la pidan.
//  • Quien se suscribe después recibe de inmediato el último valor (0 lecturas).
//  • Al irse el último consumidor la escucha NO se cierra de inmediato: sigue viva durante
//    TIEMPO_DE_GRACIA_MS. Reabrir un modal dentro de ese plazo no vuelve a leer la colección:
//    solo llegan los documentos que cambiaron (1 lectura por cambio).
//  • Al cerrar sesión o cambiar de usuario se cierran todas.
//
//   suscribirCompartido(clave, (emitir) => onSnapshot(q, (snap) => emitir(datos)), callback)
//
// `abrir` recibe `emitir` (entrega un valor) y `fallar` (si la escucha termina con error) y debe devolver
// la función que cancela la escucha. Tras un error la entrada se descarta: el siguiente que la pida la reabre.
export const TIEMPO_DE_GRACIA_MS = 30 * 60 * 1000;

const entradas = new Map();

// Cada consumidor recibe su propia copia superficial, por si alguno ordena o modifica la lista
export function copiarEstructura(valor) {
  if (Array.isArray(valor)) return valor.slice();
  if (valor instanceof Map) return new Map(valor);
  return valor;
}

function cerrarEntrada(clave) {
  const entrada = entradas.get(clave);
  if (!entrada) return;
  clearTimeout(entrada.temporizador);
  const cerrar = entrada.cerrar;
  entrada.cerrar = null;
  entradas.delete(clave);
  if (typeof cerrar === 'function') cerrar();
}

export function cerrarSuscripcionesCompartidas() {
  [...entradas.keys()].forEach(cerrarEntrada);
}

// Copia puntual del último valor, solo si la escucha está viva (los datos son los de ahora, 0 lecturas).
// Devuelve { valor } o null si nadie la está escuchando: en ese caso conviene leer de la BD.
export function leerCompartido(clave) {
  const entrada = entradas.get(clave);
  if (!entrada || !entrada.cerrar || !entrada.tieneValor) return null;
  return { valor: copiarEstructura(entrada.valor) };
}

export function suscribirCompartido(clave, abrir, callback, clonar = copiarEstructura, alError = null) {
  let entrada = entradas.get(clave);
  if (!entrada) {
    entrada = { oyentes: new Set(), valor: undefined, tieneValor: false, cerrar: null, temporizador: null };
    entradas.set(clave, entrada);
  }
  const actual = entrada;
  clearTimeout(actual.temporizador);
  actual.temporizador = null;

  const oyente = { callback, clonar, alError };
  actual.oyentes.add(oyente);
  if (actual.tieneValor) callback(clonar(actual.valor));

  if (!actual.cerrar) {
    const emitir = (valor) => {
      actual.valor = valor;
      actual.tieneValor = true;
      actual.oyentes.forEach((o) => o.callback(o.clonar(valor)));
    };
    const fallar = (error) => {
      const afectados = [...actual.oyentes];
      if (entradas.get(clave) === actual) cerrarEntrada(clave);
      afectados.forEach((o) => o.alError?.(error));
    };
    try {
      const cerrar = abrir(emitir, fallar) ?? (() => {});
      if (entradas.get(clave) === actual) actual.cerrar = cerrar;
      else cerrar(); // la escucha falló o se cerró mientras se estaba abriendo
    } catch (error) {
      // Si la consulta no se puede construir (p. ej. un `local` vacío) no queda ningún oyente huérfano
      actual.oyentes.delete(oyente);
      if (actual.oyentes.size === 0 && entradas.get(clave) === actual) entradas.delete(clave);
      throw error;
    }
  }

  return () => {
    if (!actual.oyentes.delete(oyente)) return;
    if (actual.oyentes.size > 0 || entradas.get(clave) !== actual) return;
    actual.temporizador = setTimeout(() => {
      if (entradas.get(clave) === actual && actual.oyentes.size === 0) cerrarEntrada(clave);
    }, TIEMPO_DE_GRACIA_MS);
  };
}

// Cierre de sesión o cambio de usuario: no se conservan datos ni escuchas del usuario anterior
let uidActual = null;
onAuthStateChanged(auth, (usuario) => {
  const uid = usuario?.uid ?? null;
  if (uidActual !== null && uid !== uidActual) cerrarSuscripcionesCompartidas();
  uidActual = uid;
});