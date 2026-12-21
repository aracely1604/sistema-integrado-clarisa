import React, { useEffect, useRef, useState } from 'react';
import { createUserWithEmailAndPassword, deleteUser, sendPasswordResetEmail, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { collection, doc, getDoc, getDocs, limit, onSnapshot, query, setDoc, where } from 'firebase/firestore';
import {
  construirLocalAsignado, contrasenaSegura, mensajeContrasenaSegura, normalizarLocal, normalizarRol,
  formatearRut, normalizarRut, obtenerOpcionRol, obtenerVistaInicial, opcionesRol, rolTieneTurno, rutConFormatoValido, rutValido,
} from '../models/authModel';
import { auth, db } from '../firebase';
import { iniciarRegistroSesion } from '../controllers/EmpleadoControl';
import { enviarVerificacionCorreo, logoutEmpleado, ultimaConexionPrevia } from '../controllers/AuthControl';
import { obtenerHorarioDeUsuario } from '../controllers/TurnoControl';
import { estadoTurno, mensajeFueraDeTurno } from '../models/TurnoSesionModel';
import {
  MAX_INTENTOS, contrasenaCambiadaTrasBloqueo, correoValido, esErrorDeCredenciales, normalizarCorreo,
  obtenerBloqueo, quitarBloqueo, registrarIntentoFallido, suscribirBloqueo,
} from '../controllers/BloqueoLoginControl';
import '../styles/views/login.css';

function Login({ navigate, notify }) {
  const montadoRef = useRef(true);
  useEffect(() => {
    montadoRef.current = true;
    return () => { montadoRef.current = false; };
  }, []);

  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const passRef = useRef(null);
  const botonEntrarRef = useRef(null);
  const enviandoRef = useRef(false); // evita contar dos veces un mismo intento (doble Enter o doble clic)
  const [enviando, setEnviando] = useState(false);

  // Cuenta bloqueada por intentos fallidos (HU-51). No vence con el tiempo: la desbloquea el
  // Administrador o el cambio de contraseña.
  const [correoBloqueado, setCorreoBloqueado] = useState('');
  const bloqueado = Boolean(correoBloqueado) && normalizarCorreo(user) === correoBloqueado;

  // Si el Administrador la desbloquea mientras esta pantalla está abierta, se habilita sola.
  useEffect(() => {
    if (!correoBloqueado) return undefined;
    return suscribirBloqueo(correoBloqueado, (estado) => {
      if (estado.bloqueado || enviandoRef.current) return; // durante un ingreso lo resuelve handleLogin
      setCorreoBloqueado('');
      notify('Tu cuenta fue desbloqueada. Ya puedes iniciar sesión.', 'success');
    });
  }, [correoBloqueado, notify]);

  // Correo sin verificar: la contraseña es correcta, pero falta abrir el enlace enviado.
  const [correoSinVerificar, setCorreoSinVerificar] = useState('');
  const sinVerificar = Boolean(correoSinVerificar) && normalizarCorreo(user) === correoSinVerificar;

  const [modoRegistro, setModoRegistro] = useState(false);
  const [solicitudPendienteUid, setSolicitudPendienteUid] = useState(() => localStorage.getItem('solicitudPendienteUid') || '');
  const [registro, setRegistro] = useState({
    nombre: '',
    apellido: '',
    rut: '',
    correo: '',
    contrasena: '',
    telefono: '',
  });

  useEffect(() => {
    if (!solicitudPendienteUid) return undefined;

    const cancelarEscucha = onSnapshot(
      doc(db, 'solicitudesUsuarios', solicitudPendienteUid),
      (resultado) => {
        if (!resultado.exists()) return;

        const solicitud = resultado.data();
        if (solicitud.estado === 'rechazada') {
          notify('Tu solicitud de creación de cuenta fue rechazada.', 'error');
          localStorage.removeItem('solicitudPendienteUid');
          setSolicitudPendienteUid('');
        }

        if (solicitud.estado === 'aceptada') {
          notify('Tu cuenta fue aceptada. Ya puedes iniciar sesión.', 'success');
          localStorage.removeItem('solicitudPendienteUid');
          setSolicitudPendienteUid('');
        }
      },
      (error) => {
        console.error('No se pudo escuchar la solicitud:', error);
      },
    );

    return () => cancelarEscucha();
  }, [solicitudPendienteUid, notify]);

  // Registra la entrada en historialPersonal, cierra el registro pendiente de una sesión anterior
  // (usando su última presencia) y marca sesionActiva. Si falla, no bloquea el inicio de sesión.
  const registrarInicioSesion = async (usuario) => {
    const clave = usuario.perfilId || usuario.uid;
    if (!clave) return;
    try {
      await iniciarRegistroSesion(clave, usuario.turno ?? 'dia', ultimaConexionPrevia(clave) ?? usuario.ultimaConexion ?? null);
    } catch (error) {
      console.error('No se pudo registrar el inicio de sesión:', error);
    }
  };

  const iniciarSesion = async (usuario) => {
    // `activo` es booleano. Solo se bloquea si es false explícito (cuentas antiguas sin el campo siguen entrando).
    if (usuario.activo === false) {
      notify('Tu cuenta se encuentra deshabilitada.', 'error');
      signOut(auth).catch(() => {});
      return;
    }

    // Fuera de turno no se registra la entrada. Si quedó abierta una sesión anterior, su salida se
    // anota con la última señal que dio, no con la hora de este intento.
    const turno = estadoTurno(usuario, await obtenerHorarioDeUsuario(usuario));
    if (turno && !turno.dentro) {
      const clave = usuario.perfilId || usuario.uid;
      notify(mensajeFueraDeTurno(turno), 'aviso');
      await logoutEmpleado(clave, {
        motivo: 'sin_conexion', fecha: ultimaConexionPrevia(clave) ?? usuario.ultimaConexion,
      });
      return;
    }

    localStorage.setItem('sesion', JSON.stringify(usuario));

    // El registro de historial corre en segundo plano (ya captura sus propios errores).
    // Esperarlo retrasaba el navigate y te devolvía al Portal segundos después.
    registrarInicioSesion(usuario);

    // Si el router ya sacó al usuario de /login, no navegues ni notifiques
    if (!montadoRef.current) return;

    notify('Bienvenido/a ' + (usuario.nombre || usuario.user || usuario.email), 'success');
    navigate(`/${obtenerVistaInicial(usuario)}`, { replace: true });
  };

  const buscarUsuarioFirestore = async (email, uid) => {
    const usuariosRef = collection(db, 'usuarios');
    for (const campo of ['user', 'email', 'correo']) {
      const resultado = await getDocs(query(usuariosRef, where(campo, '==', email), limit(1)));
      if (!resultado.empty) return { ...resultado.docs[0].data(), uid, perfilId: resultado.docs[0].id };
    }
    const porUid = await getDocs(query(usuariosRef, where('uid', '==', uid), limit(1)));
    return porUid.empty
      ? null
      : { ...porUid.docs[0].data(), uid, perfilId: porUid.docs[0].id };
  };

  const recuperarUsuarioAceptado = async (email, uid) => {
    const solicitudesRef = collection(db, 'solicitudesUsuarios');
    let aceptada = await getDocs(query(solicitudesRef, where('uid', '==', uid), limit(5)));
    let solicitudAceptada = aceptada.docs.find((documento) => documento.data().estado === 'aceptada');
    if (!solicitudAceptada) {
      for (const campo of ['user', 'email', 'correo']) {
        aceptada = await getDocs(query(solicitudesRef, where(campo, '==', email)));
        solicitudAceptada = aceptada.docs.find((documento) => documento.data().estado === 'aceptada');
        if (solicitudAceptada) break;
      }
    }
    if (!solicitudAceptada) return null;

    const solicitud = solicitudAceptada.data();
    // Formato nuevo: la solicitud guarda rol, localAsignado y turno tal cual se eligieron.
    // Formato antiguo: se reconstruye desde la opción de rol (authModel).
    let rol;
    let localAsignado;
    let turno;
    if (solicitud.localAsignado && typeof solicitud.localAsignado === 'object') {
      rol = normalizarRol(solicitud.rolAsignadoValue);
      localAsignado = solicitud.localAsignado;
      turno = solicitud.turno ?? null;
    } else {
      const valorAsignado = solicitud.rolAsignadoValue || opcionesRol.find((opcion) => opcion.label.toLowerCase() === String(solicitud.rolAsignado || '').toLowerCase())?.value;
      const opcion = obtenerOpcionRol(valorAsignado || 'cajero_almacen');
      const localLegado = normalizarLocal(opcion.local);
      rol = normalizarRol(opcion.rol);
      localAsignado = construirLocalAsignado(localLegado ? [localLegado] : []);
      turno = rolTieneTurno(rol) ? 'dia' : null;
    }
    const usuarioAceptado = {
      uid,
      user: [solicitud.nombre, solicitud.apellido].filter(Boolean).join(' ') || solicitud.user || email,
      email: String(solicitud.email || solicitud.correo || solicitud.user || email).trim().toLowerCase(),
      nombre: solicitud.nombre || '',
      apellido: solicitud.apellido || '',
      rut: solicitud.rut || '',
      telefono: solicitud.telefono || '',
      rol,
      localAsignado,
      turno,
      restriccionHorario: rolTieneTurno(rol),
      activo: true,
      aprobadoEn: solicitud.aprobadaEn || new Date().toISOString(),
    };
    await setDoc(doc(db, 'usuarios', uid), usuarioAceptado, { merge: true });
    return usuarioAceptado;
  };

  const activarEscuchaSolicitud = (uid) => {
    localStorage.setItem('solicitudPendienteUid', uid);
    setSolicitudPendienteUid(uid);
  };

  // El aviso se cierra con Enter. Se quita el foco del campo para que esa tecla no envíe otro intento.
  const avisar = (mensaje, tipo) => {
    document.activeElement?.blur?.();
    notify(mensaje, tipo);
  };

  const mostrarBloqueo = (email) => {
    setCorreoBloqueado(email);
    avisar('Tu cuenta está bloqueada. Contacta con el Administrador para que la desbloquee, o puedes cambiar tu contraseña.', 'error');
  };

  // El enlace se envía en el primer intento; después, solo si la persona pide reenviarlo.
  const pedirVerificacion = async (firebaseUser, email, enviar) => {
    let mensaje = 'Tu correo aún no está verificado. Abre el enlace que te enviamos y vuelve a iniciar sesión.';
    let tipo = 'aviso';
    if (enviar) {
      try {
        await enviarVerificacionCorreo(firebaseUser);
        mensaje = `Debes verificar tu correo para entrar. Enviamos un enlace a ${email}: ábrelo y vuelve a iniciar sesión.`;
      } catch (error) {
        console.error('No se pudo enviar la verificación de correo:', error);
        tipo = 'error';
        mensaje = error?.code === 'auth/too-many-requests'
          ? 'Ya te enviamos un enlace de verificación hace poco. Revisa tu correo o espera unos minutos para pedir otro.'
          : 'Tu correo no está verificado y no se pudo enviar el enlace. Inténtalo de nuevo.';
      }
    }
    await signOut(auth);
    setCorreoSinVerificar(email);
    avisar(mensaje, tipo);
  };

  const handleLogin = async ({ trasCambioDeContrasena = false, reenviarVerificacion = false } = {}) => {
    if (enviandoRef.current || (bloqueado && !trasCambioDeContrasena)) return;
    const email = normalizarCorreo(user);
    const p = pass.trim();

    if (!email || !p) {
      avisar('Por favor, ingresa tu correo y contraseña.', 'error');
      return;
    }
    if (!correoValido(email)) {
      avisar('El correo no es válido.', 'error');
      return;
    }

    let autenticado = false;
    enviandoRef.current = true;
    setEnviando(true);
    try {
      const estado = await obtenerBloqueo(email);
      if (!estado.bloqueado) setCorreoBloqueado('');
      if (estado.bloqueado) {
        if (!trasCambioDeContrasena) {
          mostrarBloqueo(email);
          return;
        }
        if (!(await contrasenaCambiadaTrasBloqueo(email, p, estado.bloqueadoEn))) {
          avisar('La cuenta sigue bloqueada. Cambia la contraseña desde el correo que te enviamos e ingresa con la nueva.', 'error');
          return;
        }
      }

      // A newly approved account can still be signed in from the account
      // creation flow. Refresh the Firebase auth event so AuthContext reloads
      // the approved role and does not keep the earlier role-less profile.
      if (auth.currentUser) await signOut(auth);
      const credenciales = await signInWithEmailAndPassword(auth, email, p);
      autenticado = true;
      setCorreoBloqueado('');
      if (estado.fallidos > 0) {
        quitarBloqueo(email).catch((error) => console.error('No se pudo reiniciar el conteo de intentos:', error));
      }
      if (!credenciales.user.emailVerified) {
        await pedirVerificacion(credenciales.user, email, reenviarVerificacion || !sinVerificar);
        return;
      }
      setCorreoSinVerificar('');
      const uid = credenciales.user.uid;
      const docSnap = await getDoc(doc(db, 'usuarios', uid));

      if (docSnap.exists()) {
        const perfil = { uid, ...docSnap.data() };
        if (!perfil.rol) {
          const perfilAceptado = await recuperarUsuarioAceptado(email, uid);
          if (perfilAceptado) {
            await iniciarSesion(perfilAceptado);
            return;
          }
        }
        await iniciarSesion(perfil);
        return;
      }


      const usuarioPorCorreo = await buscarUsuarioFirestore(email, uid);

      if (usuarioPorCorreo) {
        if (!usuarioPorCorreo.rol) {
          const perfilAceptado = await recuperarUsuarioAceptado(email, uid);
          if (perfilAceptado) {
            await iniciarSesion(perfilAceptado);
            return;
          }
        }
        await iniciarSesion(usuarioPorCorreo);
        return;
      }

      const usuarioAceptado = await recuperarUsuarioAceptado(email, uid);
      if (usuarioAceptado) {
        await iniciarSesion(usuarioAceptado);
        return;
      }

      activarEscuchaSolicitud(uid);
      avisar('Tu cuenta existe en Auth, pero aún no fue aprobada por el administrador.', 'info');
    } catch (error) {
      // La contraseña era correcta y AuthContext cerró la sesión (fuera de turno o cuenta
      // deshabilitada): el motivo ya se muestra desde ahí.
      if (autenticado && !auth.currentUser) return;
      console.error(error);
      // Solo cuentan los errores de correo o contraseña; una falla de red no gasta un intento.
      if (!esErrorDeCredenciales(error)) {
        if (error?.code === 'auth/too-many-requests') avisar('Demasiados intentos seguidos. Espera un momento e inténtalo de nuevo.', 'error');
        else avisar('No se pudo iniciar sesión. Revisa tu conexión e inténtalo de nuevo.', 'error');
        return;
      }
      const { fallidos, bloqueado: quedoBloqueada } = await registrarIntentoFallido(email);
      if (quedoBloqueada) {
        mostrarBloqueo(email);
        return;
      }
      const restantes = MAX_INTENTOS + 1 - fallidos;
      avisar(`Correo o contraseña incorrectos, o cuenta aún no aprobada. ${restantes === 1 ? 'Te queda 1 intento' : `Te quedan ${restantes} intentos`} antes de que la cuenta se bloquee.`, 'error');
    } finally {
      enviandoRef.current = false;
      if (montadoRef.current) setEnviando(false);
    }
  };

  const restablecerContrasena = async () => {
    const email = user.trim().toLowerCase();

    if (!email) {
      notify('Ingresa tu correo electrónico para restablecer la contraseña.', 'error');
      return;
    }

    try {
      auth.languageCode = 'es';
      await sendPasswordResetEmail(auth, email);
      notify('Te enviamos un correo para restablecer la contraseña.', 'success');
    } catch (error) {
      console.error('Error al enviar restablecimiento de contraseña:', error);
      if (error.code === 'auth/invalid-email') notify('El correo no es válido.', 'error');
      else notify('No se pudo enviar el correo de restablecimiento.', 'error');
    }
  };

  const actualizarRegistro = (campo, valor) => {
    setRegistro((actual) => ({ ...actual, [campo]: campo === 'rut' ? formatearRut(valor) : valor }));
  };

  const rutYaRegistrado = async (rut) => {
    const normalizado = normalizarRut(rut);
    const [usuarios, solicitudes] = await Promise.all([
      getDocs(collection(db, 'usuarios')),
      getDocs(collection(db, 'solicitudesUsuarios')),
    ]);
    return [...usuarios.docs, ...solicitudes.docs].some((documento) => (
      normalizarRut(documento.data().rut) === normalizado
    ));
  };

  const crearCuenta = async (e) => {
    e.preventDefault();
    const nombre = registro.nombre.trim();
    const apellido = registro.apellido.trim();
    const rut = registro.rut.trim();
    const correo = registro.correo.trim().toLowerCase();
    const contrasena = registro.contrasena.trim();
    const telefono = registro.telefono.trim();

    if (!nombre || !apellido || !rut || !correo || !contrasena || !telefono) {
      notify('Completa todos los campos para crear la cuenta.', 'error');
      return;
    }

    if (!rutConFormatoValido(rut) || !rutValido(rut)) {
      notify('Ingresa un RUT válido con formato 12.345.678-9.', 'error');
      return;
    }

    if (!contrasenaSegura(contrasena)) {
      notify(mensajeContrasenaSegura, 'error');
      return;
    }

    let credencialesCreadas = null;
    let verificandoRut = false;
    try {
      // Crear la identidad primero permite que las reglas de Firestore que exigen
      // una sesión autenticada permitan consultar el RUT antes de guardar la solicitud.
      credencialesCreadas = await createUserWithEmailAndPassword(auth, correo, contrasena);
      verificandoRut = true;
      if (await rutYaRegistrado(rut)) {
        await deleteUser(credencialesCreadas.user);
        credencialesCreadas = null;
        verificandoRut = false;
        notify('Este RUT ya está registrado o tiene una solicitud de cuenta.', 'error');
        return;
      }
      verificandoRut = false;

      const uid = credencialesCreadas.user.uid;
      const solicitud = {
        uid,
        user: `${nombre} ${apellido}`.trim(),
        email: correo,
        nombre,
        apellido,
        rut,
        telefono,
        rol: 'pendiente',
        estado: 'pendiente', // estado de la SOLICITUD (pendiente | aceptada | rechazada), no de la cuenta
        creadaEn: new Date().toISOString(),
      };

      await setDoc(doc(db, 'solicitudesUsuarios', uid), solicitud);
      await setDoc(doc(db, 'notificacionesAdmin', `usuario-${uid}`), {
        tipo: 'solicitud_usuario',
        mensaje: `${nombre} ${apellido} solicitó crear una cuenta.`,
        uid,
        leida: false,
        creadaEn: new Date().toISOString(),
      });

      // Si el envío falla, la cuenta queda solicitada igual: el enlace se vuelve a enviar al iniciar sesión.
      let enlaceEnviado = true;
      try {
        await enviarVerificacionCorreo(credencialesCreadas.user);
      } catch (error) {
        enlaceEnviado = false;
        console.error('No se pudo enviar la verificación de correo:', error);
      }

      setRegistro({ nombre: '', apellido: '', rut: '', correo: '', contrasena: '', telefono: '' });
      setModoRegistro(false);
      activarEscuchaSolicitud(uid);
      notify(
        enlaceEnviado
          ? `Cuenta solicitada. Verifica tu correo con el enlace que enviamos a ${correo}. Además, el administrador debe aprobarla y asignar el rol.`
          : 'Cuenta solicitada. El administrador debe aprobarla y asignar el rol. Al iniciar sesión te enviaremos el enlace para verificar tu correo.',
        'success',
      );
    } catch (error) {
      console.error('Error al crear solicitud:', error);
      if (verificandoRut && credencialesCreadas?.user) {
        try {
          await deleteUser(credencialesCreadas.user);
          credencialesCreadas = null;
          await signOut(auth);
        } catch (errorLimpieza) {
          console.error('No se pudo eliminar la cuenta creada durante la verificación del RUT:', errorLimpieza);
        }
      }
      if (error.code === 'auth/email-already-in-use') notify('El correo ya está registrado.', 'error');
      else if (error.code === 'auth/invalid-email') notify('El correo no es válido.', 'error');
      else if (error.code === 'permission-denied' && verificandoRut) notify('No se pudo comprobar si el RUT está registrado. Inténtalo nuevamente.', 'error');
      else if (error.code === 'permission-denied') notify('No se pudo guardar la solicitud de cuenta. Inténtalo nuevamente.', 'error');
      else notify('No se pudo crear la cuenta.', 'error');
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-panel">
        <img className="brand-mark" src="/sivep-logo.png" alt="SIVEP" />
        <p className="eyebrow eyebrow-centrada">Sistema de ventas y existencias</p>
        <h1>{modoRegistro ? 'Crear cuenta' : 'Inicio de sesión'}</h1>
        <p className="muted">
          {modoRegistro ? 'Tu solicitud quedará pendiente hasta que el administrador la acepte.' : 'Ingresa con tu correo para entrar directo a tu módulo.'}
        </p>

        {modoRegistro ? (
          <form onSubmit={crearCuenta} className="auth-register-form">
            <input className="field" value={registro.nombre} onChange={(e) => actualizarRegistro('nombre', e.target.value)} placeholder="Nombres" />
            <input className="field" value={registro.apellido} onChange={(e) => actualizarRegistro('apellido', e.target.value)} placeholder="Apellidos" />
            <input className="field" inputMode="text" autoCapitalize="characters" maxLength={12} value={registro.rut} onChange={(e) => actualizarRegistro('rut', e.target.value)} placeholder="RUT 12.345.678-9" aria-label="RUT" />
            <input className="field" type="email" value={registro.correo} onChange={(e) => actualizarRegistro('correo', e.target.value)} placeholder="Correo electrónico" />
            <input className="field" type="password" value={registro.contrasena} onChange={(e) => actualizarRegistro('contrasena', e.target.value)} placeholder="Contraseña" />
            <input className="field" value={registro.telefono} onChange={(e) => actualizarRegistro('telefono', e.target.value)} placeholder="Número de teléfono" />
            <p className="hint">{mensajeContrasenaSegura}</p>
            <button type="submit" className="btn btn-primary btn-full">Solicitar cuenta</button>
          </form>
        ) : (
          <>
            <input
              value={user}
              onChange={(e) => setUser(e.target.value)}
              placeholder="Correo electrónico"
              className="field"
              type="email"
              autoComplete="username"
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                e.stopPropagation();
                passRef.current?.focus();
              }}
            />
            <input
              ref={passRef}
              type="password"
              autoComplete="current-password"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
              placeholder="Contraseña"
              className="field"
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                e.stopPropagation();
                botonEntrarRef.current?.click();
              }}
            />
            {sinVerificar && !bloqueado && (
              <div className="auth-verificacion" role="status">
                <strong>Verifica tu correo</strong>
                <p>
                  Abre el enlace que enviamos a {correoSinVerificar} y vuelve a iniciar sesión. Si no lo
                  encuentras, revisa la carpeta de spam.
                </p>
                <button
                  type="button"
                  onClick={() => handleLogin({ reenviarVerificacion: true })}
                  className="link-button auth-reset"
                  disabled={enviando}
                >
                  Reenviar enlace
                </button>
              </div>
            )}
            {bloqueado ? (
              <div className="auth-bloqueo" role="alert">
                <strong>Cuenta bloqueada</strong>
                <p>
                  Superaste los {MAX_INTENTOS} intentos permitidos. Contacta con el Administrador para que
                  desbloquee tu cuenta, o puedes cambiar tu contraseña.
                </p>
                <button type="button" onClick={restablecerContrasena} className="btn btn-secondary btn-full">
                  Cambiar contraseña
                </button>
                <button
                  type="button"
                  onClick={() => handleLogin({ trasCambioDeContrasena: true })}
                  className="link-button auth-reset"
                  disabled={enviando}
                >
                  {enviando ? 'Comprobando…' : 'Ya la cambié: entrar con la nueva'}
                </button>
              </div>
            ) : (
              <button type="button" onClick={restablecerContrasena} className="link-button auth-reset">
                ¿Olvidaste tu contraseña?
              </button>
            )}
            <button
              ref={botonEntrarRef}
              type="button"
              onClick={() => handleLogin()}
              className="btn btn-primary btn-full"
              disabled={bloqueado || enviando}
            >
              {bloqueado ? 'Cuenta bloqueada' : enviando ? 'Entrando…' : 'Iniciar sesión'}
            </button>
          </>
        )}

        <button type="button" className="btn btn-secondary btn-full" onClick={() => setModoRegistro(!modoRegistro)}>
          {modoRegistro ? 'Volver al inicio de sesión' : 'Crear cuenta'}
        </button>
      </section>
    </main>
  );
}

export default Login;
