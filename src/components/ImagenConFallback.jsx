import { useCallback, useEffect, useState } from 'react';
import { recordarImagen, estaRecordada } from './imagenesEnMemoria';

// Estilos para encajar una foto dentro de un contenedor de tamaño fijo (ícono, avatar, miniatura)
export const FOTO_CUBRE = { width: '100%', height: '100%', objectFit: 'cover', display: 'block' };
export const CONTENEDOR_FOTO = { overflow: 'hidden', padding: 0 };

// Mientras descarga, la foto no ocupa espacio: en su lugar se ve el respaldo. Sigue dentro del flujo
// (sin `position: absolute`) para que la carga diferida la detecte bien en listas con scroll.
const OCULTA = { width: 1, height: 1, marginLeft: -1, opacity: 0, pointerEvents: 'none' };
const ESPERA_REINTENTO_MS = 2500;

function Foto({ url, alt, fallback, style }) {
  const [estado, setEstado]       = useState(() => (estaRecordada(url) ? 'lista' : 'cargando'));
  const [reintento, setReintento] = useState(false);

  useEffect(() => {
    if (estado !== 'fallo' || reintento) return undefined;
    const temporizador = setTimeout(() => { setReintento(true); setEstado('cargando'); }, ESPERA_REINTENTO_MS);
    return () => clearTimeout(temporizador);
  }, [estado, reintento]);

  // Una foto que ya está en el navegador puede quedar completa antes de que React escuche `onLoad`
  const alMontar = useCallback((img) => {
    if (img?.complete && img.naturalWidth > 0) setEstado('lista');
  }, []);

  if (estado === 'fallo') return fallback;
  const lista = estado === 'lista';
  return (
    <>
      {!lista && fallback}
      <img
        ref={alMontar}
        src={url}
        alt={lista ? alt : ''}
        loading="lazy"
        decoding="async"
        onLoad={() => { recordarImagen(url); setEstado('lista'); }}
        onError={() => setEstado('fallo')}
        style={lista ? style : OCULTA}
      />
    </>
  );
}

// ─── Foto con respaldo ───────────────────────────────────────────────────────
// Muestra `fallback` (iniciales, ícono, emoji…) si no hay URL, mientras la foto descarga o si el enlace
// está roto. Si la descarga falla, reintenta una vez (cortes breves de conexión).
// Sin `style`, la imagen toma el estilo del CSS del contenedor.
export default function ImagenConFallback({ url, alt = '', fallback = null, style }) {
  if (!url) return fallback;
  return <Foto key={url} url={url} alt={alt} fallback={fallback} style={style} />;
}
