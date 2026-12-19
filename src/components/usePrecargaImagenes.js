import { useEffect } from 'react';
import { precargarImagenes } from './imagenesEnMemoria';

const POR_TANDA = 12; // igual que las tandas de useScrollInfinito

// ─── Precarga de fotos en listas por tandas ──────────────────────────────────
// `urls` son las fotos de la lista completa y `desde` cuántos elementos ya se muestran:
// se adelanta solo la tanda siguiente, para que al bajar aparezca con sus fotos.
export default function usePrecargaImagenes(urls, desde = 0) {
  const clave = urls.slice(desde, desde + POR_TANDA).filter(Boolean).join('\n');

  useEffect(() => {
    if (!clave) return undefined;
    // Espera un momento para no competir con las fotos que ya están a la vista
    const temporizador = setTimeout(() => precargarImagenes(clave.split('\n')), 300);
    return () => clearTimeout(temporizador);
  }, [clave]);
}
