import React, { useState, useEffect } from 'react';
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useNavigate,
} from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';

import Login from './views/Login';
import Portal from './views/Portal';
import Admin from './views/Admin';
import Almacen from './views/Almacen';
import Delivery from './views/Delivery';
import Cafeteria from './views/Cafeteria';
import ComidaRapida from './views/ComidaRapida';
import Cocinero from './views/Cocinero';
import Perfil from './views/Perfil'

import AlertasScreen from './screens/AlertasScreen'

import { AuthProvider, useAuth } from './controllers/AuthContext';
import SessionWarningBanner from './controllers/SessionWarningBanner';
import { asegurarAdminInicial, crearToast } from './controllers/appController';
import { localesDeUsuario, normalizarRol } from './models/authModel';
import AvisoCentral from './components/AvisoCentral';

import './styles/App.css';

function AppRoutes({ notify, notifyInventario }) {
  const { usuario, cargando, avisoSesion, setAvisoSesion } = useAuth();
  const navigate = useNavigate();

  // El sistema cerró la sesión (fin de turno, fuera de turno, desconexión o cuenta deshabilitada):
  // se vuelve al login y se explica por qué.
  useEffect(() => {
    if (!avisoSesion || usuario) return;
    setAvisoSesion(null);
    navigate('/login', { replace: true });
    notify(avisoSesion, 'aviso');
  }, [avisoSesion, usuario, setAvisoSesion, navigate, notify]);

  const rol = normalizarRol(usuario?.rol);
  const locales = localesDeUsuario(usuario);
  const puedeAbrirLocal = (local) => rol === 'administrador'
    || (['supervisor', 'cajero'].includes(rol) && locales.includes(local));
  // Firebase puede reconocer la contraseña antes de que el administrador
  // apruebe la cuenta. Solo habilitamos rutas privadas con un rol válido.
  const usuarioAutorizado = Boolean(
    usuario
    && usuario.rol
    && usuario.activo !== false,
  );

  // Las vistas de acceso usan nombres de módulo (por ejemplo, "portal").
  // Esta adaptación conserva el enrutamiento real de React Router.
  const navegarVista = (vista) => navigate(vista.startsWith('/') ? vista : `/${vista}`);

  if (cargando) {
    return (
      <div className="app-loading">
        <span className="app-spinner" aria-label="Cargando" />
      </div>
    );
  }

  return (
    <Routes>
      {!usuarioAutorizado ? (
        <>
          <Route path="/login" element={<Login navigate={navegarVista} notify={notify} />} />
          <Route path="/portal" element={<Portal navigate={navegarVista} notify={notify} />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </>
      ) : (
        <>
          <Route path="/alertas" element={<AlertasScreen notify={notifyInventario} />} />

          <Route path="/portal" element={<Portal navigate={navegarVista} notify={notify} />} />
          <Route path="/admin" element={['administrador', 'supervisor'].includes(rol) ? <Admin notify={notify} /> : <Navigate to="/portal" replace />} />
          <Route path="/almacen" element={puedeAbrirLocal('almacen') ? <Almacen notify={notify} /> : <Navigate to="/portal" replace />} />
          <Route path="/delivery" element={['administrador', 'supervisor', 'delivery'].includes(rol) ? <Delivery notify={notify} /> : <Navigate to="/portal" replace />} />
          <Route path="/cocinero" element={['administrador', 'supervisor', 'cocinero'].includes(rol) ? <Cocinero notify={notify} /> : <Navigate to="/portal" replace />} />
          <Route path="/cafeteria" element={puedeAbrirLocal('cafeteria') ? <Cafeteria notify={notify} /> : <Navigate to="/portal" replace />} />
          <Route path="/comidaRapida" element={puedeAbrirLocal('comidaRapida') ? <ComidaRapida notify={notify} /> : <Navigate to="/portal" replace />} />
          <Route path="/comida_rapida" element={puedeAbrirLocal('comidaRapida') ? <ComidaRapida notify={notify} /> : <Navigate to="/portal" replace />} />
          <Route path="/perfil" element={<Perfil notify={notify} />} />
          <Route path="*" element={<Navigate to="/portal" replace />} />
        </>
      )}
    </Routes>
  );
}

function App() {
  const [toast, setToast] = useState(null);
  const [aviso, setAviso] = useState(null);

  const notifyInventario = (message, type = 'info') => {
    setToast(crearToast(message, type));
    window.clearTimeout(window.__toastTimer);
    window.__toastTimer = window.setTimeout(() => setToast(null), 8000);
  };
  const notify = (message, type = 'info', decision = null) => {
    window.clearTimeout(window.__toastTimer);
    setToast(null);
    setAviso({
      texto: message,
      tipo: type === 'success' ? 'exito' : type,
      esDecision: typeof decision?.onAceptar === 'function',
      alAceptar: decision?.onAceptar,
      alCancelar: decision?.onCancelar,
    });
  };

  useEffect(() => {
    asegurarAdminInicial();
  }, []);

  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <div className="app-container">
            <AppRoutes notify={notify} notifyInventario={notifyInventario} />
            <SessionWarningBanner />
            <AvisoCentral
              aviso={aviso}
              onAceptar={() => { aviso?.alAceptar?.(); setAviso(null); }}
              onCancelar={() => { aviso?.alCancelar?.(); setAviso(null); }}
            />
            {toast && (
              <div className={`toast toast-${toast.type}`} role="status">
                <span className="toast-icon">
                  {toast.type === 'success' ? 'OK' : toast.type === 'error' ? '!' : 'i'}
                </span>
                <span>{toast.message}</span>
              </div>
            )}
          </div>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
