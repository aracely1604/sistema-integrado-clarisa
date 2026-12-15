import {
  collection, doc, setDoc, updateDoc,
  getDocs, query, where, onSnapshot,
} from 'firebase/firestore';
import { db } from '../firebase';
import { ProductoModel } from '../models/ProductoModel';
import { subirImagen, eliminarImagen, exigirImagenValida } from './ImagenControl';
import { suscribirCompartido } from './SuscripcionesCompartidas';

// ─── Constantes ───
const COLECCION = 'productos';

// ─── Validación ───
export function validarNombreProducto(nombre) {
  const n = String(nombre ?? '').trim();

  if (!n) return 'El nombre es obligatorio';

  const caracteresPermitidos = /^[\p{L}\p{N}\s .,()\-\/°×%+&]+$/u;

  if (!caracteresPermitidos.test(n)) {
    return 'El nombre contiene caracteres especiales no permitidos';
  }

  if (!/\p{L}/u.test(n)) {
    return 'El nombre debe incluir letras: no puede ser solo números';
  }

  return '';
}

export function validarProducto({ nombre, categoria, codigoBarra, unidadMedida }) {
  const errores = {};
  const errorNombre = validarNombreProducto(nombre);
  if (errorNombre) errores.nombre = errorNombre;
  if (!categoria) errores.categoria = 'Selecciona una categoría';
  if (!codigoBarra || !codigoBarra.trim()) errores.codigoBarra = 'El código de barras es obligatorio';
  if (!unidadMedida) errores.unidadMedida = 'Selecciona una unidad de medida';

  if (Object.keys(errores).length > 0) {
    const err = new Error('Datos de producto inválidos');
    err.errores = errores;
    throw err;
  }
}

// ─── Contenido por unidad (g o ml que trae cada unidad; solo productos por unidad) ───
export function normalizarContenidoGlobal({ unidadMedida, contenidoPorUnidad, unidadContenido }) {
  const c = Number(contenidoPorUnidad);
  if (unidadMedida !== 'unidad' || !c) return { contenidoPorUnidad: 0, unidadContenido: null };
  if (!Number.isFinite(c) || c < 0 || c > 10000000 || !['g', 'ml', 'ud'].includes(unidadContenido)) {
    const err = new Error('Contenido por unidad inválido');
    err.errores = { contenidoPorUnidad: 'Ingresa un contenido válido (mayor que 0)' };
    throw err;
  }
  return { contenidoPorUnidad: c, unidadContenido };
}

// ─── Variantes de un mismo código ───
function digitoVerificadorEan13(doce) {
  let suma = 0;
  for (let i = 0; i < 12; i += 1) suma += Number(doce[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (suma % 10)) % 10;
}

export function variantesCodigoBarra(codigo) {
  const c = String(codigo ?? '').trim();
  const variantes = new Set([c]);
  if (/^\d{12}$/.test(c)) {
    variantes.add(c + digitoVerificadorEan13(c));
    variantes.add(`0${c}`);
  } else if (/^\d{13}$/.test(c)) {
    if (digitoVerificadorEan13(c.slice(0, 12)) === Number(c[12])) variantes.add(c.slice(0, 12));
    if (c[0] === '0') variantes.add(c.slice(1));
  }
  return [...variantes];
}

// ─── Buscar por código de barras ───
export async function obtenerProductoPorCodigoBarra(codigoBarra) {
  const codigo = (codigoBarra ?? '').trim();
  if (!codigo) return null;

  const variantes = variantesCodigoBarra(codigo);
  const q = variantes.length === 1
    ? query(collection(db, COLECCION), where('codigoBarra', '==', codigo))
    : query(collection(db, COLECCION), where('codigoBarra', 'in', variantes));
  const snap = await getDocs(q);
  if (snap.empty) return null;

  const docSnap = snap.docs[0];
  return ProductoModel.fromFirebase(docSnap.id, docSnap.data());
}

// ─── Crear producto global ───
export async function crearProductoGlobal(form, archivoImagen = null) {
  validarProducto(form);
  exigirImagenValida(archivoImagen);
  const contenido = normalizarContenidoGlobal(form);

  const existente = await obtenerProductoPorCodigoBarra(form.codigoBarra);
  if (existente) {
    const err = new Error('Ya existe un producto con ese código de barras');
    err.errores = { codigoBarra: 'Ya existe un producto con ese código de barras' };
    throw err;
  }

  const ref = doc(collection(db, COLECCION));

  let imagen = { imagenUrl: '', imagenPath: '' };
  if (archivoImagen) imagen = await subirImagen('productos', ref.id, archivoImagen);

  const producto = new ProductoModel({ ...form, ...imagen, ...contenido });
  try {
    await setDoc(ref, producto.toFirebase());
  } catch (err) {
    await eliminarImagen(imagen.imagenPath);
    throw err;
  }
  return ProductoModel.fromFirebase(ref.id, producto.toFirebase());
}

// ─── Actualizar datos base de un producto global ───
export async function actualizarProductoGlobal(
  idProducto, cambios, archivoImagen = null, imagenPathAnterior = '',
) {
  validarProducto(cambios);
  exigirImagenValida(archivoImagen);

  const datos = {
    nombre:        cambios.nombre.trim(),
    categoria:     cambios.categoria,
    codigoBarra:   cambios.codigoBarra.trim(),
    unidadMedida:  cambios.unidadMedida,
    actualizadoEn: new Date().toISOString(),
  };

  if (cambios.vence !== undefined) datos.vence = Boolean(cambios.vence);
  // Solo se toca el contenido si quien llama lo envía
  if (cambios.contenidoPorUnidad !== undefined) Object.assign(datos, normalizarContenidoGlobal(cambios));

  let nueva = null;
  if (archivoImagen) {
    nueva = await subirImagen('productos', idProducto, archivoImagen);
    datos.imagenUrl  = nueva.imagenUrl;
    datos.imagenPath = nueva.imagenPath;
  }

  try {
    await updateDoc(doc(db, COLECCION, idProducto), datos);
  } catch (err) {
    await eliminarImagen(nueva?.imagenPath);
    throw err;
  }

  if (nueva) await eliminarImagen(imagenPathAnterior);
}

// ─── Agregar o cambiar solo la imagen de un producto global ───
// Devuelve { imagenUrl, imagenPath }. Si falla guardar el dato, se borra la imagen recién subida;
// si todo sale bien, se borra la anterior.
export async function actualizarImagenProductoGlobal(
  idProducto, archivoImagen, imagenPathAnterior = '', onProgress,
) {
  if (!idProducto || !archivoImagen) {
    const err = new Error('Falta la imagen');
    err.errores = { imagen: 'Selecciona una imagen' };
    throw err;
  }
  exigirImagenValida(archivoImagen);

  const nueva = await subirImagen('productos', idProducto, archivoImagen, onProgress);
  try {
    await updateDoc(doc(db, COLECCION, idProducto), {
      imagenUrl:     nueva.imagenUrl,
      imagenPath:    nueva.imagenPath,
      actualizadoEn: new Date().toISOString(),
    });
  } catch (err) {
    await eliminarImagen(nueva.imagenPath);
    throw err;
  }

  await eliminarImagen(imagenPathAnterior);
  return nueva;
}

// ─── Obtener todos los productos globales ───
export async function obtenerProductosGlobales() {
  const snap = await getDocs(query(collection(db, COLECCION)));
  return snap.docs.map((d) => ProductoModel.fromFirebase(d.id, d.data()));
}

// ─── Suscripción en vivo a todos los productos globales ───
// La escucha es compartida y sigue abierta un rato tras cerrar la pantalla (ver SuscripcionesCompartidas):
// quien la pida después recibe el catálogo al instante y solo llegan los documentos que cambiaron.
export function suscribirProductosGlobales(callback) {
  return suscribirCompartido('productosGlobales', (emitir) => {
    const q = query(collection(db, COLECCION));
    return onSnapshot(q, (snap) => {
      emitir(snap.docs.map((d) => ProductoModel.fromFirebase(d.id, d.data())));
    });
  }, callback);
}

// ─── Migración única: contenido por unidad de los locales → producto global ───
// Copia al global el contenido que cada local tenía guardado. Si dos locales discrepan
// (o el global ya tiene otro valor) no toca nada y lo devuelve en `conflictos`.
export async function migrarContenidoLocalesAGlobal() {
  const globales = new Map((await obtenerProductosGlobales()).map((p) => [p.id, p]));
  const locales = await getDocs(collection(db, 'locales'));
  const aplicar = new Map();
  const conflictos = [];

  for (const local of locales.docs) {
    const snap = await getDocs(collection(db, 'locales', local.id, 'productos'));
    snap.docs.forEach((d) => {
      const c = Number(d.data().contenidoPorUnidad) || 0;
      const u = d.data().unidadContenido;
      if (c <= 0 || !['g', 'ml', 'ud'].includes(u)) return;
      const g = globales.get(d.id);
      if (!g || g.unidadMedida !== 'unidad') return;
      const actual = g.contenidoPorUnidad > 0 ? { contenidoPorUnidad: g.contenidoPorUnidad, unidadContenido: g.unidadContenido } : aplicar.get(d.id);
      if (actual && (actual.contenidoPorUnidad !== c || actual.unidadContenido !== u)) {
        conflictos.push({ idProducto: d.id, nombre: g.nombre, local: local.id, contenido: c, unidad: u });
        return;
      }
      if (!actual) aplicar.set(d.id, { contenidoPorUnidad: c, unidadContenido: u });
    });
  }

  for (const [id, contenido] of aplicar) {
    await updateDoc(doc(db, COLECCION, id), { ...contenido, actualizadoEn: new Date().toISOString() });
  }
  return { migrados: aplicar.size, conflictos };
}