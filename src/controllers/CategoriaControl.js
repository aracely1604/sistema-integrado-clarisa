import { doc, onSnapshot, runTransaction } from 'firebase/firestore';
import { db } from '../firebase';

// ─── Constantes ───
const COLECCION = 'configuracion';
const DOC_ID = 'categorias';
const LARGO_MAX = 40;

const categoriasDocRef = () => doc(db, COLECCION, DOC_ID);

// ─── Formato y validación ───
export function normalizarCategoria(texto) {
  return String(texto ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}

export function formatearNombreCategoria(texto) {
  const t = String(texto ?? '').replace(/\s+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function validarNombreCategoria(texto) {
  const nombre = formatearNombreCategoria(texto);
  if (!nombre) return 'Escribe el nombre de la categoría';
  if (/\p{N}/u.test(nombre)) return 'La categoría no puede contener números';
  if (!/^\p{L}[\p{L}\s&.,'-]*$/u.test(nombre)) return 'Usa solo letras y espacios';
  if (nombre.length < 2) return 'El nombre es demasiado corto';
  if (nombre.length > LARGO_MAX) return `Máximo ${LARGO_MAX} caracteres`;
  return '';
}

// ─── Combinación de listas ───
export function combinarCategorias(base = [], guardadas = []) {
  const vistas = new Set();
  const resultado = [];
  for (const cat of [...base, ...guardadas]) {
    const clave = normalizarCategoria(cat);
    if (!clave || vistas.has(clave)) continue;
    vistas.add(clave);
    resultado.push(cat);
  }
  return resultado;
}

// ─── Lectura ───
function leerLista(snap) {
  const lista = snap.exists() ? snap.data()?.lista : null;
  return Array.isArray(lista) ? lista : [];
}

// ─── Siembra inicial ───
async function sembrarCategorias(base) {
  if (!base.length) return;
  await runTransaction(db, async (tx) => {
    const ref = categoriasDocRef();
    const snap = await tx.get(ref);
    if (leerLista(snap).length > 0) return;
    tx.set(ref, { lista: combinarCategorias(base, []), actualizadoEn: new Date().toISOString() });
  });
}

// ─── Suscripción en vivo ───
export function suscribirCategorias(callback, base = []) {
  return onSnapshot(
    categoriasDocRef(),
    (snap) => {
      const lista = leerLista(snap);
      if (lista.length > 0) { callback(lista); return; }
      callback(combinarCategorias(base, []));
      sembrarCategorias(base).catch(() => {  });
    },
    () => callback(combinarCategorias(base, [])),
  );
}

// ─── Agregar categoría ───
export async function agregarCategoria(nombre, base = []) {
  const error = validarNombreCategoria(nombre);
  if (error) {
    const err = new Error(error);
    err.errores = { categoria: error };
    throw err;
  }
  const limpio = formatearNombreCategoria(nombre);
  const clave = normalizarCategoria(limpio);

  return runTransaction(db, async (tx) => {
    const ref = categoriasDocRef();
    const snap = await tx.get(ref);
    const guardadas = leerLista(snap);
    const todas = combinarCategorias(guardadas.length > 0 ? guardadas : base, []);

    const existente = todas.find((c) => normalizarCategoria(c) === clave);
    if (existente) return existente;

    tx.set(ref, { lista: [...todas, limpio], actualizadoEn: new Date().toISOString() });
    return limpio;
  });
}
