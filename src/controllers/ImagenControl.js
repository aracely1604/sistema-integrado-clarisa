import { ref, uploadBytesResumable, getDownloadURL, deleteObject } from 'firebase/storage';
import { storage } from '../firebase';

// ─── Constantes ───
export const TIPOS_IMAGEN_PERMITIDOS = ['image/jpeg', 'image/png', 'image/webp'];
export const TAMANO_MAX_MB = 5;
const LADO_MAX_PX = 512;
const CALIDAD_WEBP = 0.76;
const CALIDAD_JPEG = 0.8;
// Cada foto se guarda con un nombre único (si cambia, cambia la URL): el navegador puede conservarla
const CACHE_UN_ANIO = 'public, max-age=31536000, immutable';

// ─── Validación ───
export function validarImagen(file) {
  if (!file) return '';
  if (!TIPOS_IMAGEN_PERMITIDOS.includes(file.type)) {
    return 'Formato no válido. Usa JPG, PNG o WebP';
  }
  if (file.size > TAMANO_MAX_MB * 1024 * 1024) {
    return `La imagen supera los ${TAMANO_MAX_MB} MB`;
  }
  return '';
}

export function exigirImagenValida(file) {
  const mensaje = validarImagen(file);
  if (mensaje) {
    const err = new Error('Imagen inválida');
    err.errores = { imagen: mensaje };
    throw err;
  }
}

// ─── Redimensionado en el navegador ───
const aBlob = (canvas, tipo, calidad) => new Promise((resolve) => canvas.toBlob(resolve, tipo, calidad));

async function optimizarImagen(file) {
  try {
    const bitmap = await createImageBitmap(file);
    const escala = Math.min(1, LADO_MAX_PX / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width  = Math.round(bitmap.width * escala);
    canvas.height = Math.round(bitmap.height * escala);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();

    let blob = await aBlob(canvas, 'image/webp', CALIDAD_WEBP);
    if (blob?.type !== 'image/webp') {
      // Safari no genera WebP: se usa JPEG (fondo blanco) en vez de subir la foto original, que pesa varios MB
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      blob = await aBlob(canvas, 'image/jpeg', CALIDAD_JPEG);
      if (blob?.type !== 'image/jpeg') return file;
    }
    return blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

const EXTENSIONES = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };

// ─── Subir ───
export async function subirImagen(carpeta, idDoc, file, onProgress) {
  exigirImagenValida(file);
  const blob = await optimizarImagen(file);
  const extension = EXTENSIONES[blob.type] ?? 'jpg';
  const imagenPath = `${carpeta}/${idDoc}/${Date.now()}.${extension}`;
  const archivoRef = ref(storage, imagenPath);

  try {
    const subida = uploadBytesResumable(archivoRef, blob, { contentType: blob.type, cacheControl: CACHE_UN_ANIO });
    await new Promise((resolve, reject) => {
      subida.on('state_changed', (snapshot) => {
        if (snapshot.totalBytes > 0) {
          onProgress?.(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
        }
      }, reject, resolve);
    });
    const imagenUrl = await getDownloadURL(archivoRef);
    return { imagenUrl, imagenPath };
  } catch (e) {
    const err = new Error('No se pudo subir la imagen');
    err.errores = { imagen: 'No se pudo subir la imagen. Intenta nuevamente.' };
    throw err;
  }
}

// ─── Eliminar ───
export async function eliminarImagen(imagenPath) {
  if (!imagenPath) return;
  try {
    await deleteObject(ref(storage, imagenPath));
  } catch (e) {
    if (e?.code !== 'storage/object-not-found') {
      console.warn('No se pudo eliminar la imagen de Storage:', imagenPath, e);
    }
  }
}
