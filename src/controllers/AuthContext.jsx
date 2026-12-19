import { createContext, useContext, useEffect, useState, useRef } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { collection, doc, getDoc, onSnapshot, query, where, limit, getDocs, updateDoc, waitForPendingWrites } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { logoutEmpleado, actualizarPresencia, fijarSesionActual, fijarTurnoActual } from './AuthControl';
import { obtenerHorarioDeUsuario } from './TurnoControl';
import { normalizarRol, localesDeUsuario, rolTieneTurno } from '../models/authModel';
import { estadoTurno, mensajeFinDeTurno, mensajeFueraDeTurno, tieneRestriccionDeTurno } from '../models/TurnoSesionModel';

// ─── Constantes ───
const AuthContext = createContext(null);
const NODO = 'usuarios';
const AVISO_DESHABILITADA = 'Tu cuenta se encuentra deshabilitada. Contacta con el Administrador.';
const AVISO_SIN_VERIFICAR = 'Debes verificar tu correo para usar el sistema. Inicia sesión y te enviaremos el enlace.';
const AVISO_DESCONEXION = 'Tu sesión se cerró porque el equipo perdió la conexión. Vuelve a iniciar sesión.';

// ─── Roles ───
function esAdministrador(datos) {
  return ['administrador', 'supervisor'].includes(normalizarRol(datos?.rol));
}

// ─── Locales asignados ───
export function localesAsignados(localAsignado) {
  const normalizarLocal = (valor) => {
    const clave = String(valor || '').trim().toLowerCase().replaceAll(' ', '_');
    if (['comidarapida', 'comida_rapida', 'comida'].includes(clave)) return 'comidaRapida';
    if (['cafeteria', 'cafetería'].includes(clave)) return 'cafeteria';
    if (['almacen', 'almacén'].includes(clave)) return 'almacen';
    return null;
  };
  if (typeof localAsignado === 'string') {
    const local = normalizarLocal(localAsignado);
    return local ? [local] : [];
  }
  if (!localAsignado || typeof localAsignado !== 'object') return [];
  return Object.entries(localAsignado)
    .filter(([, asignado]) => asignado === true)
    .map(([nombre]) => normalizarLocal(nombre))
    .filter(Boolean);
}

// ─── Presencia ───
// Con la app abierta, ultimaConexion se renueva cada 2 min (hasta 3 min si la pestaña está en segundo plano).
// Cada señal es una escritura en Firestore. Debe ser bastante menor que MINUTOS_SIN_SENAL (functions/cerrarSesiones.js).
// Si deja de renovarse, la sesión se considera desconectada aunque nadie haya pulsado "Salir".
const INTERVALO_PRESENCIA_MS = 2 * 60 * 1000;
const UMBRAL_PRESENCIA_MS = 4 * 60 * 1000;

export function estaRealmenteEnLinea(usuario) {
  if (!usuario?.sesionActiva || !usuario?.ultimaConexion) return false;
  const ultima = new Date(usuario.ultimaConexion).getTime();
  return Date.now() - ultima < UMBRAL_PRESENCIA_MS;
}

// ─── Cierre por desconexión ───
// La función programada (carpeta functions) cierra en el servidor las sesiones sin señal y guarda
// sesionCerradaEn. Este equipo debe salir solo si inició sesión antes de ese cierre; un ingreso
// posterior es válido. authTime es la hora de ingreso de este equipo según el servidor.
async function fueCerradaPorDesconexion(firebaseUser, datos) {
  if (!datos?.sesionCerradaEn) return false;
  try {
    const { authTime } = await firebaseUser.getIdTokenResult();
    return new Date(authTime).getTime() < new Date(datos.sesionCerradaEn).getTime();
  } catch {
    return false; // sin conexión no se puede comprobar; se revisa con el próximo cambio
  }
}

// Espera (máximo 10 s) a que se suba lo que quedó guardado sin internet antes de salir.
async function esperarEscriturasPendientes() {
  await Promise.race([
    waitForPendingWrites(db).catch(() => {}),
    new Promise((resolver) => setTimeout(resolver, 10 * 1000)),
  ]);
}

// ─── Proveedor de autenticación ───
export function AuthProvider({ children }) {

  // ─── Estado ───
  const [usuario,     setUsuario]     = useState(null);
  const [cargando,    setCargando]    = useState(true);
  const [localActivo, setLocalActivo] = useState('comidaRapida');
  const [avisoSesion, setAvisoSesion] = useState(null); // motivo de un cierre que no pidió la persona

  const cierreAutoRef  = useRef(null);
  const saliendoRef = useRef(false);
  const cierreDesconexionRef = useRef(false);

  // ─── Temporizadores ───
  function limpiarTimers() {
    if (cierreAutoRef.current) clearTimeout(cierreAutoRef.current);
    cierreAutoRef.current = null;
  }

  // ─── Salida de una sesión ya cerrada por el servidor ───
  // No usa logoutEmpleado: la salida ya quedó registrada y podría cerrar la sesión de otro equipo.
  async function salirPorDesconexion(firebaseUser) {
    if (cierreDesconexionRef.current || auth.currentUser !== firebaseUser) return;
    cierreDesconexionRef.current = true;
    await esperarEscriturasPendientes();
    if (auth.currentUser !== firebaseUser) return;
    localStorage.removeItem('sesion');
    await signOut(auth);
    setAvisoSesion(AVISO_DESCONEXION);
  }

  // ─── Salida decidida por el sistema ───
  async function salirConAviso(perfilId, aviso, opciones) {
    if (saliendoRef.current) return;
    saliendoRef.current = true;
    localStorage.removeItem('sesion');
    await logoutEmpleado(perfilId, opciones);
    setAvisoSesion(aviso);
  }

  // Si el equipo estuvo suspendido, la salida se anota a la hora en que terminó el turno.
  function salirPorFinDeTurno(perfilId, turno) {
    return salirConAviso(perfilId, mensajeFinDeTurno(turno), {
      motivo: turno.extra ? 'tiempo_extra' : 'fin_turno',
      fecha: Math.min(Date.now(), turno.fin),
      turno,
    });
  }

  // ─── Auth listener ───
  useEffect(() => {
    let unsubDB = null;

    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (unsubDB) { unsubDB(); unsubDB = null; }
      limpiarTimers();
      cierreDesconexionRef.current = false;
      saliendoRef.current = false;

      if (!firebaseUser) {
        fijarSesionActual(null);
        setUsuario(null);
        setCargando(false);
        return;
      }

      // Sin correo verificado no se carga el perfil, así que no se abre ninguna vista privada.
      // Login.jsx envía el enlace y explica qué hacer; aquí solo se cierra una sesión guardada antes.
      if (!firebaseUser.emailVerified) {
        fijarSesionActual(null);
        setUsuario(null);
        if (localStorage.getItem('sesion')) {
          localStorage.removeItem('sesion');
          await signOut(auth);
          setAvisoSesion(AVISO_SIN_VERIFICAR);
        }
        setCargando(false);
        return;
      }

      setCargando(true);

      let usuarioRef = doc(db, NODO, firebaseUser.uid);
      let snap = await getDoc(usuarioRef);

      if (!snap.exists() && firebaseUser.email) {
        for (const campo of ['user', 'email', 'correo']) {
          const usuarios = await getDocs(query(
            collection(db, NODO), where(campo, '==', firebaseUser.email.toLowerCase()), limit(1),
          ));
          if (!usuarios.empty) {
            usuarioRef = usuarios.docs[0].ref;
            snap = usuarios.docs[0];
            break;
          }
        }
      }

      if (snap.exists()) {
        let datos = snap.data();
        if (await fueCerradaPorDesconexion(firebaseUser, datos)) {
          await salirPorDesconexion(firebaseUser);
          return;
        }
        const nombreCompleto = [datos.nombre, datos.apellido].filter(Boolean).join(' ').trim();
        const correoUsuario = String(firebaseUser.email || datos.email || (String(datos.user || '').includes('@') ? datos.user : '')).trim().toLowerCase();
        const datosIdentidad = {
          ...(nombreCompleto ? { user: nombreCompleto } : {}),
          ...(correoUsuario ? { email: correoUsuario } : {}),
        };
        if (Object.entries(datosIdentidad).some(([campo, valor]) => datos[campo] !== valor)) {
          try {
            await updateDoc(usuarioRef, datosIdentidad);
            datos = { ...datos, ...datosIdentidad };
          } catch (error) {
            console.warn('No se pudo normalizar el perfil de usuario en Firebase:', error);
          }
        }
        fijarSesionActual(usuarioRef.id, datos.ultimaConexion ?? null);

        // Si quedó abierta una sesión anterior, su salida es la última señal que dio, no la hora actual.
        if (datos.activo === false) {
          await salirConAviso(usuarioRef.id, AVISO_DESHABILITADA, {
            motivo: 'cuenta_desactivada', fecha: datos.ultimaConexion,
          });
          return;
        }

        const turnoInicial = estadoTurno(datos, await obtenerHorarioDeUsuario(datos));
        if (turnoInicial && !turnoInicial.dentro) {
          await salirConAviso(usuarioRef.id, mensajeFueraDeTurno(turnoInicial), {
            motivo: 'sin_conexion', fecha: datos.ultimaConexion,
          });
          return;
        }

        actualizarPresencia(usuarioRef.id);

        unsubDB = onSnapshot(usuarioRef, async (snapRT) => {
          if (snapRT.exists()) {
            const datos = snapRT.data();
            if (await fueCerradaPorDesconexion(firebaseUser, datos)) {
              await salirPorDesconexion(firebaseUser);
              return;
            }
            if (auth.currentUser !== firebaseUser) return; // salió mientras se comprobaba
            if (datos.activo === false) {
              await salirConAviso(usuarioRef.id, AVISO_DESHABILITADA, { motivo: 'cuenta_desactivada' });
              return;
            }
            const esAdmin = esAdministrador(datos);
            const restriccionHorario = datos.restriccionHorario ?? rolTieneTurno(datos.rol);
            const turno = datos.turno || (restriccionHorario ? 'dia' : null);

            const horarioLocal = await obtenerHorarioDeUsuario(datos);
            if (auth.currentUser !== firebaseUser) return;
            const turnoActual = estadoTurno(datos, horarioLocal);
            if (turnoActual && !turnoActual.dentro) {
              await salirPorFinDeTurno(usuarioRef.id, turnoActual);
              return;
            }

            const nuevoUsuario = {
              ...datos,
              uid: firebaseUser.uid,
              perfilId: usuarioRef.id,
              email: firebaseUser.email || datos.email,
              user: [datos.nombre, datos.apellido].filter(Boolean).join(' ').trim() || datos.user || firebaseUser.email,
              rol: normalizarRol(datos.rol),
              esAdmin,
              horarioLocal,
              turno,
              restriccionHorario,
            };
            setUsuario(nuevoUsuario);
            setLocalActivo(prev => {
              const locales = localesDeUsuario(datos);
              if (locales.length > 0 && !locales.includes(prev)) {
                return locales[0];
              }
              return locales.length > 0 ? prev : 'comida';
            });
          }
          setCargando(false);
        });

      } else {
        setUsuario({
          uid:   firebaseUser.uid,
          email: firebaseUser.email,
          rol:   null,
        });
        setCargando(false);
      }
    });

    return () => {
      unsubAuth();
      if (unsubDB) unsubDB();
      limpiarTimers();
    };
  }, []);

  // ─── Presencia periódica ───
  useEffect(() => {
    if (!usuario) return;
    const avisarPresencia = () => actualizarPresencia(usuario.perfilId);
    avisarPresencia();
    const intervalo = setInterval(avisarPresencia, INTERVALO_PRESENCIA_MS);
    return () => clearInterval(intervalo);
  }, [usuario?.uid, usuario?.perfilId]);

  // ─── Cierre automático al fin de turno ───
  // Se vuelve a programar con cada cambio del usuario; así respeta el tiempo extra aprobado.
  useEffect(() => {
    limpiarTimers();
    const turno = tieneRestriccionDeTurno(usuario) ? estadoTurno(usuario, usuario.horarioLocal) : null;
    fijarTurnoActual(turno);
    if (!turno) return undefined;

    cierreAutoRef.current = setTimeout(
      () => salirPorFinDeTurno(usuario.perfilId, turno),
      Math.max(0, turno.fin - Date.now()),
    );
    return () => limpiarTimers();
  }, [usuario]);

  // ─── Valor del contexto ───
  return (
    <AuthContext.Provider value={{ usuario, cargando, localActivo, setLocalActivo, avisoSesion, setAvisoSesion }}>
      {children}
    </AuthContext.Provider>
  );
}

// ─── Hook ───
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  return ctx;
}
