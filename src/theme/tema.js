// ─────────────────────────────────────────────────────────────────────────────
// TEMA CENTRAL DEL SISTEMA  (único lugar para cambiar colores y tipografía)
//
//  · Tipografía: fuente y 6 niveles de texto (título de página, título, sección,
//    subtítulo, cuerpo, etiqueta).
//  · Colores adaptativos (cambian entre claro y oscuro): fondo, superficies, bordes,
//    textos, botones, estados (éxito / aviso / peligro / info).
//  · Colores fijos (no cambian con el modo oscuro): marca y pantallas de diseño claro
//    (Portal, Horarios, Reportes, Credencial, Personal).
//  · Colores por rol y por local.
//
//  En JS:   import { C, ROLES_TEMA, LOCALES_TEMA } from '../theme/tema';   style={{ color: C.peligro }}
//  En CSS:  color: var(--color-peligro);   font-size: var(--texto-titulo-tam);
//
//  ThemeContext llama aplicarTema('claro' | 'oscuro') al cambiar de modo.
// ─────────────────────────────────────────────────────────────────────────────

// ─── Tipografía ───
const FUENTE = "'Inter', 'Segoe UI', system-ui, -apple-system, Roboto, 'Helvetica Neue', Arial, sans-serif";

export const TIPOGRAFIA = {
  fuenteBase: FUENTE,
  fuenteTitulo: FUENTE,
  tituloPagina: { tam: '22px', peso: 700 },
  titulo:       { tam: '17px', peso: 700 },
  seccion:      { tam: '15px', peso: 600 },
  subtitulo:    { tam: '12px', peso: 400 },
  cuerpo:       { tam: '14px', peso: 400 },
  etiqueta:     { tam: '11px', peso: 600 },
  pequeno:      { tam: '12px', peso: 400 },
};

// ─── Estilo del sistema (mismo look que App.css y global.css, que NO se modifican) ───
//  fondo #F5F7FB · texto #0F172A · botón principal #0F766E (verde azulado) · botón secundario #E2E8F0
//  bordes #E2E8F0 / campos #CBD5E1 · radio de botones, campos y paneles 8 px
//  Si ese diseño cambia, se actualizan aquí los mismos valores.

// ─── Colores base de la interfaz (los que usa ThemeContext como `colors` y las variables --c-*) ───
export const COLORES_UI = {
  claro: {
    bg: '#F5F7FB', surface: '#FFFFFF', surface2: '#F8FAFC', border: '#E2E8F0',
    textPrimary: '#0F172A', textSecondary: '#64748B', placeholder: '#94A3B8',
    accentText: '#0F766E', btnBg: '#0F766E', btnText: '#FFFFFF',
  },
  oscuro: {
    bg: '#111210', surface: '#1C1D1B', surface2: '#252623', border: 'rgba(255,255,255,0.09)',
    textPrimary: '#EDEBE6', textSecondary: '#888680', placeholder: '#555450',
    accentText: '#4FD1C5', btnBg: '#2DB5A8', btnText: '#06201E',
  },
};

// ─── Colores adaptativos (claro / oscuro) ───
const PALETAS = {
  claro: {
    fondo: '#F5F7FB', superficie: '#FFFFFF', superficieSuave: '#F8FAFC',
    borde: '#E2E8F0', bordeFuerte: '#CBD5E1',
    textoTitulo: '#0F172A', textoSubtitulo: '#64748B', texto: '#0F172A',
    textoSecundario: '#64748B', textoSuave: '#94A3B8', textoInverso: '#FFFFFF',
    acento: '#0F766E', boton: '#0F766E', botonTexto: '#FFFFFF',
    botonSecundario: '#E2E8F0', botonSecundarioTexto: '#0F172A', botonPeligro: '#DC2626',
    exito: '#639922',  exitoFondo: '#EAF3DE',  exitoTexto: '#27500A',  exitoBorde: '#C0DD97',
    aviso: '#BA7517',  avisoFondo: '#FAEEDA',  avisoTexto: '#633806',  avisoBorde: '#FAC775',
    peligro: '#E24B4A', peligroFondo: '#FCEBEB', peligroTexto: '#791F1F', peligroBorde: '#F7C1C1',
    info: '#378ADD',   infoFondo: '#E6F1FB',   infoTexto: '#0C447C',   infoBorde: '#B5D4F4',
    graficoMargen: '#64748B', graficoCosto: '#94A3B8', graficoVenta: '#334155', graficoTendencia: '#7C3AED',
  },
  oscuro: {
    fondo: '#111210', superficie: '#1C1D1B', superficieSuave: '#252623',
    borde: '#3A3D3F', bordeFuerte: '#4A4E50',
    textoTitulo: '#F4F4F2', textoSubtitulo: '#B8BDBE', texto: '#EDEBE6',
    textoSecundario: '#9AA5A6', textoSuave: '#6F706C', textoInverso: '#1B1B1B',
    acento: '#4FD1C5', boton: '#2DB5A8', botonTexto: '#06201E',
    botonSecundario: '#2B2D2F', botonSecundarioTexto: '#EDEBE6', botonPeligro: '#F06B6A',
    exito: '#7DB83A',  exitoFondo: '#22301A',  exitoTexto: '#BFE08F',  exitoBorde: '#3C5A22',
    aviso: '#D9923A',  avisoFondo: '#3A2C16',  avisoTexto: '#F2CF9A',  avisoBorde: '#6B4C1E',
    peligro: '#F06B6A', peligroFondo: '#3D2121', peligroTexto: '#F5B5B4', peligroBorde: '#6B3030',
    info: '#5BA3EC',   infoFondo: '#18283B',   infoTexto: '#A9CDF5',   infoBorde: '#2C4A6B',
    graficoMargen: '#94A3B8', graficoCosto: '#64748B', graficoVenta: '#CBD5E1', graficoTendencia: '#A78BFA',
  },
};

// ─── Colores fijos: no cambian con el modo oscuro ───
// "claro*": pantallas de diseño claro (Portal, Horarios, Reportes, Credencial, Personal).
// Para que esas pantallas también oscurezcan, basta darles aquí un valor distinto en PALETAS_FIJAS.oscuro.
const FIJOS = {
  sobreColor: '#FFFFFF',
  marca: '#0F766E', marcaOscura: '#0B5D58', marcaFondo: '#ECFDF5', marcaFondoSuave: '#EAF5F2',
  azul: '#2563EB', azulFondo: '#EFF6FF', azulBorde: '#BFDBFE',
  naranja: '#EA580C', naranjaFondo: '#FFF7ED',
  morado: '#7C3AED', moradoFondo: '#F5F3FF',
  claroTextoTitulo: '#0F172A', claroTexto: '#334155', claroTextoSecundario: '#64748B', claroTextoSuave: '#94A3B8',
  claroBorde: '#E2E8F0', claroBordeFuerte: '#CBD5E1', claroFondoSuave: '#F8FAFC', claroSuperficie: '#FFFFFF',
  claroBoton: '#374151', claroBotonHover: '#1F2937',
};
const PALETAS_FIJAS = { claro: FIJOS, oscuro: FIJOS };

// ─── Forma: bordes, sombras y fondo (como App.css) ───
const FORMA = {
  claro: {
    'radio-boton': '8px', 'radio-campo': '8px', 'radio-panel': '8px',
    'sombra-panel': '0 24px 80px rgba(15, 23, 42, 0.12)',
    'sombra-boton-primario': '0 12px 26px rgba(15, 118, 110, 0.24)',
    'sombra-foco': 'rgba(15, 118, 110, 0.14)',
    'fondo-app': 'radial-gradient(circle at top left, rgba(18, 184, 134, 0.18), transparent 32rem), radial-gradient(circle at top right, rgba(14, 165, 233, 0.16), transparent 34rem), #F5F7FB',
  },
  oscuro: {
    'radio-boton': '8px', 'radio-campo': '8px', 'radio-panel': '8px',
    'sombra-panel': '0 24px 80px rgba(0, 0, 0, 0.5)',
    'sombra-boton-primario': 'none',
    'sombra-foco': 'rgba(79, 209, 197, 0.22)',
    'fondo-app': '#111210',
  },
};

// ─── Colores por rol ───
export const ROLES_DEF = {
  administrador: { bg: '#EEEDFE', text: '#3C3489' },
  supervisor: { bg: '#EAF3DE', text: '#27500A' },
  cajero:     { bg: '#E6F1FB', text: '#0C447C' },
  delivery:   { bg: '#FAEEDA', text: '#633806' },
  cocinero:   { bg: '#FCE8E6', text: '#9C2C20' },
};

// ─── Colores por local ───
export const LOCALES_DEF = {
  comidaRapida: { bg: '#E6F1FB', text: '#0C447C', dot: '#378ADD' },
  almacen:      { bg: '#EAF3DE', text: '#27500A', dot: '#639922' },
  cafeteria:    { bg: '#FAEEDA', text: '#633806', dot: '#BA7517' },
  delivery:     { bg: '#E1F5EE', text: '#085041', dot: '#1D9E75' },
};

// ─── Utilidades ───
const kebab = (s) => s.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

// C.peligro → 'var(--color-peligro)'
export const C = Object.fromEntries(
  [...Object.keys(PALETAS.claro), ...Object.keys(FIJOS)].map((k) => [k, `var(--color-${kebab(k)})`]),
);

// ROLES_TEMA.administrador → { bg: 'var(--rol-administrador-bg)', text: 'var(--rol-administrador-texto)' }
export const ROLES_TEMA = Object.fromEntries(
  Object.keys(ROLES_DEF).map((r) => [r, { bg: `var(--rol-${r}-bg)`, text: `var(--rol-${r}-texto)` }]),
);

// LOCALES_TEMA.cafeteria → { bg, text, dot } como variables CSS
export const LOCALES_TEMA = Object.fromEntries(
  Object.keys(LOCALES_DEF).map((l) => [l, {
    bg: `var(--local-${kebab(l)}-bg)`, text: `var(--local-${kebab(l)}-texto)`, dot: `var(--local-${kebab(l)}-punto)`,
  }]),
);

// Estados de insignias (Badge)
export const ESTADOS_TEMA = {
  critical: { bg: C.peligroFondo, text: C.peligroTexto },
  out:      { bg: C.peligroFondo, text: C.peligroTexto },
  expired:  { bg: C.peligroFondo, text: C.peligroTexto },
  low:      { bg: C.avisoFondo,   text: C.avisoTexto },
  warning:  { bg: C.avisoFondo,   text: C.avisoTexto },
  ok:       { bg: C.exitoFondo,   text: C.exitoTexto },
  soon:     { bg: C.exitoFondo,   text: C.exitoTexto },
  info:     { bg: C.infoFondo,    text: C.infoTexto },
};

// ─── Generación del CSS ───
function construirCss(modo) {
  const m = modo === 'oscuro' ? 'oscuro' : 'claro';
  const t = TIPOGRAFIA;
  const nivel = (nombre, n) => `--texto-${nombre}-tam: ${n.tam}; --texto-${nombre}-peso: ${n.peso};`;
  const vars = [
    `--fuente-base: ${t.fuenteBase};`,
    `--fuente-titulo: ${t.fuenteTitulo};`,
    nivel('titulo-pagina', t.tituloPagina),
    nivel('titulo', t.titulo),
    nivel('seccion', t.seccion),
    nivel('subtitulo', t.subtitulo),
    nivel('cuerpo', t.cuerpo),
    nivel('etiqueta', t.etiqueta),
    nivel('pequeno', t.pequeno),
    // Variables de interfaz que ya usan los componentes (--c-*) y las nuevas (--color-*)
    ...Object.entries(COLORES_UI[m]).map(([k, val]) => `--c-${k}: ${val};`),
    ...Object.entries(PALETAS[m]).map(([k, val]) => `--color-${kebab(k)}: ${val};`),
    ...Object.entries(PALETAS_FIJAS[m]).map(([k, val]) => `--color-${kebab(k)}: ${val};`),
    ...Object.entries(FORMA[m]).map(([k, val]) => `--${k}: ${val};`),
    ...Object.entries(ROLES_DEF).map(([r, c]) => `--rol-${r}-bg: ${c.bg}; --rol-${r}-texto: ${c.text};`),
    ...Object.entries(LOCALES_DEF).map(([l, c]) => `--local-${kebab(l)}-bg: ${c.bg}; --local-${kebab(l)}-texto: ${c.text}; --local-${kebab(l)}-punto: ${c.dot};`),
  ].join('\n  ');

  return `:root {\n  ${vars}\n}
body { font-family: var(--fuente-base); font-size: var(--texto-cuerpo-tam); color: var(--color-texto); }
button, input, select, textarea { font-family: inherit; }
`;
}

// ─── Aplicación en el documento ───
const ID_ESTILO = 'tema-central';

export function aplicarTema(modo = 'claro') {
  if (typeof document === 'undefined') return;
  let estilo = document.getElementById(ID_ESTILO);
  if (!estilo) {
    estilo = document.createElement('style');
    estilo.id = ID_ESTILO;
    document.head.appendChild(estilo);
  }
  estilo.textContent = construirCss(modo);
  document.documentElement.dataset.tema = modo;
}

// Modo claro apenas se importa; ThemeContext lo ajusta enseguida según la preferencia guardada
if (typeof document !== 'undefined' && !document.getElementById(ID_ESTILO)) aplicarTema('claro');