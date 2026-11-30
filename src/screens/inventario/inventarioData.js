// screens/inventario/inventarioData.js
// Valores vacíos de compatibilidad. Los datos visibles se cargan desde Firebase.

export const DIAS    = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
export const HOY_IDX = new Date().getDay();

export const STOCK_DATA = [];

export const VENCIMIENTOS_DATA = [];

export const RECETAS_DATA_INIT = [];

export const PRODUCTOS_DATA_INIT = [];

export const PROVEEDORES_INIT = [];

// Se conserva la clave de fecha para compatibilidad con vistas antiguas.
export const TODAY_KEY = new Date().toISOString().split('T')[0];
export const INVENTARIO_RECIENTE_INIT = [];

export const LOCAL_LABELS = { comidaRapida: 'Comida Rápida', almacen: 'Almacén', cafeteria: 'Cafetería' };

export const LOCAL_COLORS = {
  comidaRapida:    { bg: '#E6F1FB', text: '#0C447C', dot: '#378ADD' },
  almacen:   { bg: '#EAF3DE', text: '#27500A', dot: '#639922' },
  cafeteria: { bg: '#FAEEDA', text: '#633806', dot: '#BA7517' },
};

export const LOCALES_LIST = ['comidaRapida', 'almacen', 'cafeteria'];

// lib: 'mci' se traduce a react-icons/md al construir el sidebar (Parte 2)
export const LOCAL_ICONS = {
  comidaRapida:    { icon: 'food',                    lib: 'mci' },
  almacen:   { icon: 'package-variant-closed',  lib: 'mci' },
  cafeteria: { icon: 'coffee',                  lib: 'mci' },
};

export const DIAS_SEMANA = [
  { idx: 1, label: 'Lun' },
  { idx: 2, label: 'Mar' },
  { idx: 3, label: 'Mié' },
  { idx: 4, label: 'Jue' },
  { idx: 5, label: 'Vie' },
  { idx: 6, label: 'Sáb' },
  { idx: 0, label: 'Dom' },
];
