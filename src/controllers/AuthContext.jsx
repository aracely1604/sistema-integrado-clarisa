import { createContext, useContext, useEffect, useState, useRef } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, doc, getDoc, onSnapshot, query, where, limit, getDocs, updateDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { logoutEmpleado, actualizarPresencia } from './AuthControl';
import { obtenerHorarioLocal, LOCAL_POR_DEFECTO } from '../controllers/LocalControl';
import { normalizarRol, localesDeUsuario, localHorarioDeUsuario, rolTieneTurno } from '../models/authModel';

// ─── Constantes ───
const AuthContext = createContext(null);
const NODO = 'usuarios';

// ─── Utilidades de turno ───
function tipoTurnoKey(turno) {
  return turno === 'noche' ? 'turnoNoche' : 'turnoDia';
}

function estaDentroDelTurno(turno, horarioLocal) {
  if (!horarioLocal) return true;

  const turnoModel = horarioLocal.getTurno(tipoTurnoKey(turno));
  if (!turnoModel) return true;

  const ahora = new Date();
  const partes = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ahora);
  const minutosActuales = Number(partes.find((parte) => parte.type === 'hour')?.value || 0) * 60 + Number(partes.find((parte) => parte.type === 'minute')?.value || 0);
  const inicio = turnoModel.inicioEnMinutos();
  const fin = turnoModel.finEnMinutos();

  if (turnoModel.cruzaMedianoche()) {
    return minutosActuales >= inicio || minutosActuales < fin;
  }
  return minutosActuales >= inicio && minutosActuales < fin;
}

// ─── Roles ───
function esAdministrador(datos) {
  return ['admin', 'supervisor'].includes(normalizarRol(datos?.rol));
}

function estaExentoDeRestriccionTurno(datos) {
  return esAdministrador(datos) || normalizarRol(datos?.rol) === 'cocinero';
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

// ─── Tiempo restante de turno ───
export function minutosHastaFinTurno(turno, horarioLocal) {
  if (!horarioLocal) return null;

  const turnoModel = horarioLocal.getTurno(tipoTurnoKey(turno));
  if (!turnoModel) return null;

  const inicio    = turnoModel.inicioEnMinutos();
  const fin       = turnoModel.finEnMinutos();
  const ahora     = new Date();
  const partes = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ahora);
  const minActual = Number(partes.find((parte) => parte.type === 'hour')?.value || 0) * 60 + Number(partes.find((parte) => parte.type === 'minute')?.value || 0);

  if (turnoModel.cruzaMedianoche()) {
    if (minActual >= inicio) {
      return (24 * 60 - minActual) + fin;
    }
    return minActual < fin ? fin - minActual : 0;
  }

  return minActual < fin ? fin - minActual : 0;
}

// ─── Presencia ───
// Con la app abierta, ultimaConexion se renueva cada 30 s (hasta 60 s si la pestaña está en segundo plano).
// Si deja de renovarse, la sesión se considera desconectada aunque nadie haya pulsado "Salir".
const UMBRAL_PRESENCIA_MS = 2 * 60 * 1000;

export function estaRealmenteEnLinea(usuario) {
  if (!usuario?.sesionActiva || !usuario?.ultimaConexion) return false;
  const ultima = new Date(usuario.ultimaConexion).getTime();
  return Date.now() - ultima < UMBRAL_PRESENCIA_MS;
}

// ─── Proveedor de autenticación ───
export function AuthProvider({ children }) {

  // ─── Estado ───
  const [usuario,     setUsuario]     = useState(null);
  const [cargando,    setCargando]    = useState(true);
  const [localActivo, setLocalActivo] = useState('comidaRapida');

  const cierreAutoRef  = useRef(null);
  const advertenciaRef = useRef(null);
  const cierreDeshabilitadoRef = useRef(false);

  // ─── Temporizadores ───
  function limpiarTimers() {
    if (cierreAutoRef.current)  clearTimeout(cierreAutoRef.current);
    if (advertenciaRef.current) clearTimeout(advertenciaRef.current);
    cierreAutoRef.current  = null;
    advertenciaRef.current = null;
  }

  // ─── Auth listener ───
  useEffect(() => {
    let unsubDB = null;

    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (unsubDB) { unsubDB(); unsubDB = null; }
      limpiarTimers();

      if (!firebaseUser) {
        cierreDeshabilitadoRef.current = false;
        setUsuario(null);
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
        if (datos.activo === false) {
          cierreDeshabilitadoRef.current = true;
          await logoutEmpleado(usuarioRef.id);
          return;
        }

        const restriccionHorario = datos.restriccionHorario ?? rolTieneTurno(datos.rol);
        const turno = datos.turno || (restriccionHorario ? 'dia' : null);
        if (restriccionHorario && !estaExentoDeRestriccionTurno(datos)) {
          const nombreLocal = localesDeUsuario(datos)[0] ?? LOCAL_POR_DEFECTO;
          const horario = await obtenerHorarioLocal(nombreLocal);
          if (!estaDentroDelTurno(turno, horario)) {
            await logoutEmpleado(usuarioRef.id);
            return;
          }
        }

        actualizarPresencia(usuarioRef.id);

        unsubDB = onSnapshot(usuarioRef, async (snapRT) => {
          if (snapRT.exists()) {
            const datos = snapRT.data();
            if (datos.activo === false && !cierreDeshabilitadoRef.current) {
              cierreDeshabilitadoRef.current = true;
              await logoutEmpleado(usuarioRef.id);
              return;
            }
            const esAdmin = esAdministrador(datos);
            const restriccionHorario = datos.restriccionHorario ?? rolTieneTurno(datos.rol);
            const turno = datos.turno || (restriccionHorario ? 'dia' : null);

            let horarioLocal = null;

            if (restriccionHorario && !estaExentoDeRestriccionTurno(datos)) {
              const nombreLocal = localesDeUsuario(datos)[0] ?? LOCAL_POR_DEFECTO;
              horarioLocal = await obtenerHorarioLocal(nombreLocal);
              if (!estaDentroDelTurno(turno, horarioLocal)) {
                await logoutEmpleado(usuarioRef.id);
                return;
              }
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
    const intervalo = setInterval(avisarPresencia, 30 * 1000);
    return () => clearInterval(intervalo);
  }, [usuario?.uid, usuario?.perfilId]);

  // ─── Cierre automático al fin de turno ───
  useEffect(() => {
    limpiarTimers();

    if (!usuario || estaExentoDeRestriccionTurno(usuario) || !usuario.restriccionHorario || !usuario.turno) return;


    const minsRestantes = minutosHastaFinTurno(usuario.turno, usuario.horarioLocal);
    if (!minsRestantes) {
      logoutEmpleado(usuario.perfilId).catch(() => {});
      return;
    }

    const msRestantes    = Math.max(0, minsRestantes * 60 * 1000 - new Date().getSeconds() * 1000 - new Date().getMilliseconds());
    const MS_ADVERTENCIA = 15 * 60 * 1000;

    if (msRestantes > MS_ADVERTENCIA) {
      advertenciaRef.current = setTimeout(() => {}, msRestantes - MS_ADVERTENCIA);
    }

    cierreAutoRef.current = setTimeout(async () => {
      await logoutEmpleado(usuario.perfilId).catch(() => {});
    }, msRestantes);

    return () => limpiarTimers();
  }, [usuario?.uid, usuario?.rol, usuario?.restriccionHorario, usuario?.turno, usuario?.esAdmin, usuario?.horarioLocal]);

  // ─── Valor del contexto ───
  return (
    <AuthContext.Provider value={{ usuario, cargando, localActivo, setLocalActivo }}>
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
