import { LOCALES_TEMA } from '../../theme/tema';

// ─── Días ───
export const DIAS    = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
export const HOY_IDX = new Date().getDay();

// ─── Datos iniciales vacíos ───
export const STOCK_DATA = [];

export const VENCIMIENTOS_DATA = [];

export const RECETAS_DATA_INIT = [];

export const PRODUCTOS_DATA_INIT = [];

export const PROVEEDORES_INIT = [];

export const TODAY_KEY = new Date().toISOString().split('T')[0];
export const INVENTARIO_RECIENTE_INIT = [];

// ─── Locales ───
export const LOCAL_LABELS = { comidaRapida: 'Comida Rápida', almacen: 'Almacén', cafeteria: 'Cafetería', delivery: 'Delivery' };

// Los colores de cada local se definen UNA vez en theme/tema.js
export const LOCAL_COLORS = LOCALES_TEMA;

export const LOCALES_LIST = ['comidaRapida', 'almacen', 'cafeteria'];

export const LOCAL_ICONS = {
  comidaRapida:    { icon: 'food',                    lib: 'mci' },
  almacen:   { icon: 'package-variant-closed',  lib: 'mci' },
  cafeteria: { icon: 'coffee',                  lib: 'mci' },
};

// ─── Días de la semana ───
export const DIAS_SEMANA = [
  { idx: 1, label: 'Lun' },
  { idx: 2, label: 'Mar' },
  { idx: 3, label: 'Mié' },
  { idx: 4, label: 'Jue' },
  { idx: 5, label: 'Vie' },
  { idx: 6, label: 'Sáb' },
  { idx: 0, label: 'Dom' },
];