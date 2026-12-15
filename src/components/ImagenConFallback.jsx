import { useEffect, useState } from 'react';

// Estilos para encajar una foto dentro de un contenedor de tamaño fijo (ícono, avatar, miniatura)
export const FOTO_CUBRE = { width: '100%', height: '100%', objectFit: 'cover', display: 'block' };
export const CONTENEDOR_FOTO = { overflow: 'hidden', padding: 0 };

// ─── Foto con respaldo ───────────────────────────────────────────────────────
// Muestra la foto si existe y carga bien. Si no hay URL, o el enlace está roto, muestra `fallback`
// (iniciales, ícono, emoji…). Sin `style`, la imagen toma el estilo del CSS del contenedor.
export default function ImagenConFallback({ url, alt = '', fallback = null, style }) {
  const [fallo, setFallo] = useState(false);

  useEffect(() => { setFallo(false); }, [url]);

  if (!url || fallo) return fallback;
  return <img src={url} alt={alt} loading="lazy" onError={() => setFallo(true)} style={style} />;
}