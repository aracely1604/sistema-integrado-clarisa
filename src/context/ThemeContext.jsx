import { createContext, useContext, useState, useEffect } from 'react';
import { COLORES_UI, aplicarTema } from '../theme/tema';

// Los colores se definen en theme/tema.js (única fuente de colores del sistema)
const light = COLORES_UI.claro;
const dark = COLORES_UI.oscuro;

const ThemeContext = createContext({});

const STORAGE_KEY = '@theme_mode';

export function ThemeProvider({ children }) {
  // localStorage es síncrono, así que podemos leer el valor inicial
  // directamente en el useState en vez de esperar un efecto + loading.
  const [isDark, setIsDark] = useState(() => {
    try {
      const value = window.localStorage.getItem(STORAGE_KEY);
      return value !== null ? JSON.parse(value) : false;
    } catch (error) {
      console.log('Error cargando tema:', error);
      return false;
    }
  });

  // Guardar cada vez que cambie
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(isDark));
    } catch (error) {
      console.log('Error guardando tema:', error);
    }
  }, [isDark]);

  // Las variables CSS del tema (--c-*, --color-*) siguen el modo elegido
  useEffect(() => {
    aplicarTema(isDark ? 'oscuro' : 'claro');
  }, [isDark]);

  const toggle = () => {
    setIsDark(prev => !prev);
  };

  return (
    <ThemeContext.Provider
      value={{
        colors: isDark ? dark : light,
        isDark,
        toggle,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);