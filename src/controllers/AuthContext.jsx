// context/AuthContext.js

import { createContext, useContext, useEffect, useState, useRef } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, doc, getDoc, onSnapshot, query, where, limit, getDocs, updateDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { logoutEmpleado, actualizarPresencia } from './AuthControl';
import { obtenerHorarioLocal, LOCAL_POR_DEFECTO } from '../controllers/LocalControl'; // TODO: ajustar la ruta según donde guardes LocalControl.jsx
import { normalizarRol, localesDeUsuario, rolTieneTurno } from '../models/authModel';

const AuthContext = createContext(null);
const NODO = 'usuarios';

function tipoTurnoKey(turno) {
  return turno === 'noche' ? 'turnoNoche' : 'turnoDia';
}

/**
 * @param {string} turno - 'dia' | 'noche'
 * @param {import('../models/LocalModel').LocalModel} horarioLocal - horario del local asignado
 */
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

/** Un admin/supervisor (o el antiguo 'administrador') nunca queda sujeto a la restricción de turno. */
function esAdministrador(datos) {
  return ['admin', 'supervisor'].includes(normalizarRol(datos?.rol));
}

function estaExentoDeRestriccionTurno(datos) {
  return esAdministrador(datos) || normalizarRol(datos?.rol) === 'cocinero';
}


/**

 * @param {object} localAsignado
 * @returns {string[]}
 */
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

/**
 * @param {string} turno - 'dia' | 'noche'
 * @param {import('../models/LocalModel').LocalModel} horarioLocal - horario del local asignado
 * @returns {number|null} minutos restantes, o null si no hay restricción horaria
 */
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

function getLocalInicial(datosUsuario) {
  const locales = localesAsignados(datosUsuario?.localAsignado);
  return locales.length > 0 ? locales[0] : 'comida';
}

const UMBRAL_PRESENCIA_MS = 90 * 1000; // 90s de margen sobre el intervalo de 30s

export function estaRealmenteEnLinea(usuario) {
  if (!usuario?.sesionActiva || !usuario?.ultimaConexion) return false;
  const ultima = new Date(usuario.ultimaConexion).getTime();
  return Date.now() - ultima < UMBRAL_PRESENCIA_MS;
}

export function AuthProvider({ children }) {
  const [usuario,     setUsuario]     = useState(null);
  const [cargando,    setCargando]    = useState(true);
  const [localActivo, setLocalActivo] = useState('comidaRapida');

  const cierreAutoRef  = useRef(null);
  const advertenciaRef = useRef(null);
  const cierreDeshabilitadoRef = useRef(false);

  function limpiarTimers() {
    if (cierreAutoRef.current)  clearTimeout(cierreAutoRef.current);
    if (advertenciaRef.current) clearTimeout(advertenciaRef.current);
    cierreAutoRef.current  = null;
    advertenciaRef.current = null;
  }

  // ── Auth listener ──────────────────────────────────────────────────────────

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

      let usuarioRef = doc(db, NODO, firebaseUser.uid);
      let snap = await getDoc(usuarioRef);

      // Some older accounts were saved with an auto-generated Firestore ID.
      // Resolve those profiles by email too, as Login does, so a restored
      // Firebase session does not fall back to the login screen.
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

        actualizarPresencia();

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
            // Inicializar localActivo con el primer local asignado al usuario
            setLocalActivo(prev => {
              const locales = localesDeUsuario(datos);
              // Solo actualizar si el local actual no pertenece al usuario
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

  // Presencia periódica

  useEffect(() => {
    if (!usuario) return;
    actualizarPresencia();
    const intervalo = setInterval(actualizarPresencia, 30 * 1000); // cada 30s
    return () => clearInterval(intervalo);
  }, [usuario?.uid]);

  // Cierre automático al fin de turno 

  useEffect(() => {
    limpiarTimers();


    if (!usuario || usuario.esAdmin || normalizarRol(usuario.rol) === 'cocinero' || !usuario.restriccionHorario || !usuario.turno) return;


    const minsRestantes = minutosHastaFinTurno(usuario.turno, usuario.horarioLocal);
    if (!minsRestantes) {
      logoutEmpleado(usuario.perfilId).catch(() => {});
      return;
    }

    const msRestantes    = Math.max(0, minsRestantes * 60 * 1000 - new Date().getSeconds() * 1000 - new Date().getMilliseconds());
    const MS_ADVERTENCIA = 15 * 60 * 1000;

    // Programar aviso visual (lo maneja SessionWarningBanner por su cuenta)
    if (msRestantes > MS_ADVERTENCIA) {
      advertenciaRef.current = setTimeout(() => {}, msRestantes - MS_ADVERTENCIA);
    }

    // Programar cierre automático
    cierreAutoRef.current = setTimeout(async () => {
      await logoutEmpleado(usuario.perfilId).catch(() => {});
    }, msRestantes);

    return () => limpiarTimers();
  }, [usuario?.uid, usuario?.restriccionHorario, usuario?.turno, usuario?.esAdmin, usuario?.horarioLocal]);

  //Valor del contexto

  return (
    <AuthContext.Provider value={{ usuario, cargando, localActivo, setLocalActivo }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  return ctx;
}
