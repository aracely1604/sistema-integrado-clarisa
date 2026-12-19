// ─── Fotos ya descargadas en esta sesión ─────────────────────────────────────
// Firebase Storage entrega las fotos antiguas sin caché: sin esto, al reabrir una lista el navegador
// vuelve a pedirlas. Mientras la app conserve una referencia a la imagen, la reutiliza sin ir a la red.
const MAXIMO = 300;
const imagenes = new Map(); // url → Image (la más antigua primero)
const enCurso = new Set();

export const estaRecordada = (url) => imagenes.has(url);

function guardar(url, img) {
  imagenes.delete(url);
  imagenes.set(url, img);
  if (imagenes.size > MAXIMO) imagenes.delete(imagenes.keys().next().value);
}

export function recordarImagen(url) {
  if (!url) return;
  const conocida = imagenes.get(url);
  if (conocida) { guardar(url, conocida); return; }
  const img = new Image();
  img.src = url;
  guardar(url, img);
}

// Descarga por adelantado las próximas fotos de una lista, con baja prioridad.
// Con "Ahorro de datos" activado en el teléfono no se adelanta nada.
export function precargarImagenes(urls) {
  if (navigator.connection?.saveData) return;
  urls.forEach((url) => {
    if (!url || imagenes.has(url) || enCurso.has(url)) return;
    enCurso.add(url);
    const img = new Image();
    img.decoding = 'async';
    img.fetchPriority = 'low';
    img.onload = () => { enCurso.delete(url); guardar(url, img); };
    img.onerror = () => { enCurso.delete(url); };
    img.src = url;
  });
}
