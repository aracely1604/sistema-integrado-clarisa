// ─── Controller: Receta Global ───
import {
  collection, setDoc, getDocs, getDoc, doc,
  updateDoc, deleteDoc, query, onSnapshot,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  validarReceta, validarIngrediente, esRecetaValida,
  generarIdIngrediente, normalizarTexto, recetaDesdeFirebase,
} from '../models/RecetaModel';

import { subirImagen, eliminarImagen, exigirImagenValida } from './ImagenControl';
import { suscribirCompartido, leerCompartido } from './SuscripcionesCompartidas';

// ─── Constantes ───
const RECETAS_COLLECTION = 'recetas';

// ─── Lectura ───
export async function obtenerRecetasGlobales() {
  // Si el catálogo ya se está escuchando en vivo se usa esa copia (0 lecturas)
  const compartido = leerCompartido('recetasGlobales');
  if (compartido) return compartido.valor;

  const snapshot = await getDocs(query(collection(db, RECETAS_COLLECTION)));
  return snapshot.docs.map(docSnap => recetaDesdeFirebase(docSnap.id, docSnap.data()));
}

// ─── Escucha en vivo del catálogo (compartida) ───
// Una sola escucha para todos; sigue abierta un rato tras cerrar la pantalla (ver SuscripcionesCompartidas).
export function suscribirRecetasGlobales(callback, alError) {
  return suscribirCompartido('recetasGlobales', (emitir, fallar) => (
    onSnapshot(
      query(collection(db, RECETAS_COLLECTION)),
      (snap) => emitir(snap.docs.map(docSnap => recetaDesdeFirebase(docSnap.id, docSnap.data()))),
      (error) => { console.error('[recetas] No se pudo leer el catálogo en vivo:', error); fallar(error); },
    )
  ), callback, undefined, alError);
}

export async function obtenerRecetaGlobalPorId(idReceta) {
  const ref = doc(db, RECETAS_COLLECTION, idReceta);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  return recetaDesdeFirebase(snap.id, snap.data());
}

// ─── Preparación de datos ───
function prepararIngredientes(ingredientes) {
  return ingredientes.map(ing => ({
    id: ing.id || generarIdIngrediente(),
    nombre: ing.nombre.trim(),
    cantidad: Number(ing.cantidad),
    unidadMedida: ing.unidadMedida,
    equivalencia: (ing.equivalencia ?? '').trim(),
  }));
}

// ─── Creación ───
export async function crearRecetaGlobal(datosFormulario, archivoImagen = null) {
  exigirImagenValida(archivoImagen);
  const recetasExistentes = await obtenerRecetasGlobales();

  const errores = validarReceta(datosFormulario, recetasExistentes);
  if (!esRecetaValida(errores)) {
    const error = new Error('Datos de receta inválidos');
    error.errores = errores;
    throw error;
  }

  const payload = {
    nombre: datosFormulario.nombre.trim(),
    ingredientes: prepararIngredientes(datosFormulario.ingredientes),
  };

  const docRef = doc(collection(db, RECETAS_COLLECTION));

  let imagen = { imagenUrl: '', imagenPath: '' };
  if (archivoImagen) imagen = await subirImagen('recetas', docRef.id, archivoImagen);

  const completo = { ...payload, ...imagen };
  try {
    await setDoc(docRef, completo);
  } catch (err) {
    await eliminarImagen(imagen.imagenPath);
    throw err;
  }
  return { id: docRef.id, ...completo };
}

// ─── Edición ───
export async function actualizarRecetaGlobal(
  idReceta, datosFormulario, archivoImagen = null, imagenPathAnterior = '',
) {
  exigirImagenValida(archivoImagen);
  const recetasExistentes = await obtenerRecetasGlobales();

  const errores = validarReceta(datosFormulario, recetasExistentes, idReceta);
  if (!esRecetaValida(errores)) {
    const error = new Error('Datos de receta inválidos');
    error.errores = errores;
    throw error;
  }

  const payload = {
    nombre: datosFormulario.nombre.trim(),
    ingredientes: prepararIngredientes(datosFormulario.ingredientes),
  };

  let nueva = null;
  if (archivoImagen) {
    nueva = await subirImagen('recetas', idReceta, archivoImagen);
    payload.imagenUrl  = nueva.imagenUrl;
    payload.imagenPath = nueva.imagenPath;
  }

  const ref = doc(db, RECETAS_COLLECTION, idReceta);
  try {
    await updateDoc(ref, payload);
  } catch (err) {
    await eliminarImagen(nueva?.imagenPath);
    throw err;
  }

  if (nueva) await eliminarImagen(imagenPathAnterior);
  return { id: idReceta, ...payload };
}

// ─── Eliminación ───
export async function eliminarRecetaGlobal(idReceta) {
  const ref = doc(db, RECETAS_COLLECTION, idReceta);
  const snap = await getDoc(ref);
  const imagenPath = snap.exists() ? snap.data().imagenPath : '';
  await deleteDoc(ref);
  await eliminarImagen(imagenPath);
}

// ─── Validación en vivo de un ingrediente ───
export function validarIngredienteFormulario(ingrediente) {
  return validarIngrediente(ingrediente);
}

// ─── Chequeo de nombre repetido ───
export function existeNombreReceta(nombre, recetasExistentes, idRecetaActual = null) {
  const nombreNormalizado = normalizarTexto(nombre);
  if (!nombreNormalizado) return false;
  return recetasExistentes.some(r =>
    r.id !== idRecetaActual && normalizarTexto(r.nombre) === nombreNormalizado
  );
}