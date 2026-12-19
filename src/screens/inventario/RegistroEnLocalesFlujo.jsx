import AvisoCentral from '../../components/AvisoCentral';
import { useState, useEffect, useRef } from 'react';
import { FiCheckCircle, FiX, FiImage } from 'react-icons/fi';
import { useAuth, localesAsignados } from '../../controllers/AuthContext';
import { crearProductoEnLocal, registrarMovimientoStock } from '../../controllers/LocalProductoControl';
import { suscribirProveedoresPorLocal } from '../../controllers/ProveedorControl';
import { actualizarImagenProductoGlobal } from '../../controllers/ProductoControl';
import { validarImagen, TAMANO_MAX_MB } from '../../controllers/ImagenControl';
import ImagenConFallback from '../../components/ImagenConFallback';
import { nombreProveedor } from '../../models/ProveedorModel';
import { LOCAL_LABELS, LOCALES_LIST } from './inventarioData';
import { formatearCantidadBase } from '../../models/UnidadesMedidaModel';
import { svgCode128, esCode128B } from './code128';
import { svgCodigoComercial } from './barcodeSvg';
import {
  unidadBaseDesdeUnidadMedida, convertirACantidadBase, etiquetaUnidadIngreso,
} from './gestionProductosData';

// ─── Estilos ───
const CSS = `
.rel-overlay { position: fixed; inset: 0; z-index: 3000; display: flex; align-items: center; justify-content: center;
  padding: 20px; background: rgba(0, 0, 0, 0.5); }
.rel-card { width: 100%; max-height: calc(100vh - 40px); overflow-y: auto; box-sizing: border-box; padding: 22px;
  border-radius: 18px; background: var(--c-surface, #fff); color: var(--c-textPrimary, var(--color-texto));
  border: 1px solid var(--c-border, var(--color-borde)); box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35); }
.rel-title { margin: 0; font-size: 18px; font-weight: 700; }
.rel-hint { margin: 4px 0 16px; font-size: 13px; color: var(--c-textSecondary, var(--color-texto-secundario)); }
.rel-close { background: none; border: none; cursor: pointer; padding: 4px; color: var(--c-textSecondary, var(--color-texto-secundario)); display: flex; }
.rel-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.rel-grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); }
.rel-local { padding: 16px; border-radius: 14px; border: 1.5px solid var(--c-border, var(--color-borde-fuerte)); background: var(--c-surface2, #F6F5F2); }
.rel-local-ok { border-color: var(--color-exito); }
.rel-local-title { margin: 0 0 14px; font-size: 15px; font-weight: 700; }
.rel-field { margin-bottom: 14px; }
.rel-label { display: block; margin-bottom: 6px; font-size: 12.5px; font-weight: 600; color: var(--c-textSecondary, #5F6B6C); }
.rel-input { width: 100%; box-sizing: border-box; padding: 11px 12px; font-size: 15px; border-radius: 10px;
  border: 1.5px solid var(--c-textSecondary, #8C8A84); background: var(--c-surface, #fff); color: var(--c-textPrimary, var(--color-texto));
  outline: none; transition: border-color .15s, box-shadow .15s; }
.rel-input::placeholder { color: var(--c-placeholder, #A3A19B); }
.rel-input:focus { border-color: var(--c-btnBg, var(--color-texto)); box-shadow: 0 0 0 3px rgba(80, 120, 200, 0.25); }
.rel-input:disabled { opacity: .6; cursor: not-allowed; }
.rel-input-error { border-color: var(--color-peligro); }
.rel-error { margin: 6px 0 0; font-size: 12px; color: var(--color-peligro); }
.rel-switch-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 6px 0; }
.rel-switch-text { flex: 1; min-width: 0; font-size: 13.5px; font-weight: 600; }
.rel-switch-sub { display: block; margin-top: 2px; font-size: 12px; font-weight: 400; color: var(--c-textSecondary, var(--color-texto-secundario)); }
.rel-switch { position: relative; flex-shrink: 0; width: 44px; height: 24px; padding: 0; border: none; border-radius: 999px;
  cursor: pointer; background: var(--c-border, #C9C6BF); transition: background .15s; }
.rel-switch::after { content: ''; position: absolute; top: 2px; left: 2px; width: 20px; height: 20px; border-radius: 50%;
  background: #fff; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3); transition: transform .15s; }
.rel-switch-on { background: var(--color-exito); }
.rel-switch-on::after { transform: translateX(20px); }
.rel-switch:disabled { opacity: .6; cursor: not-allowed; }
.rel-alert { margin-top: 6px; padding: 10px 12px; border-radius: 10px; font-size: 12px; line-height: 1.5;
  border: 1px solid #F2C94C; background: rgba(242, 201, 76, 0.12); }
.rel-actions { display: flex; gap: 10px; margin-top: 18px; }
.rel-btn { flex: 1; padding: 13px 16px; font-size: 14px; font-weight: 600; border-radius: 12px; cursor: pointer;
  border: 1.5px solid var(--c-border, var(--color-borde-fuerte)); background: var(--c-surface, #fff); color: var(--c-textPrimary, var(--color-texto)); }
.rel-btn-primary { background: var(--c-btnBg, var(--color-texto)); color: var(--c-btnText, #fff); border-color: var(--c-btnBg, var(--color-texto)); }
.rel-btn:disabled { opacity: .5; cursor: not-allowed; }
.rel-chip { padding: 10px 16px; font-size: 14px; font-weight: 600; border-radius: 999px; cursor: pointer;
  border: 1.5px solid var(--c-border, var(--color-borde-fuerte)); background: var(--c-surface, #fff); color: var(--c-textPrimary, var(--color-texto)); }
.rel-chip-on { background: var(--c-btnBg, var(--color-texto)); color: var(--c-btnText, #fff); border-color: var(--c-btnBg, var(--color-texto)); }
.rel-foto { display: flex; flex-direction: column; align-items: center; gap: 8px; margin: 14px 0 6px; }
.rel-foto-img { width: 96px; height: 96px; border-radius: 14px; overflow: hidden; display: flex; align-items: center; justify-content: center;
  border: 1.5px dashed var(--c-border, var(--color-borde-fuerte)); background: var(--c-surface2, #F6F5F2);
  color: var(--c-textSecondary, var(--color-texto-secundario)); }
.rel-foto-img-ok { border-style: solid; }
.rel-foto-img-error { border-color: var(--color-peligro); }
.rel-foto-img img { width: 100%; height: 100%; object-fit: cover; display: block; }
.rel-foto-btn { padding: 7px 16px; font-size: 12.5px; font-weight: 600; border-radius: 999px; cursor: pointer;
  border: 1.5px solid var(--c-border, var(--color-borde-fuerte)); background: var(--c-surface, #fff); color: var(--c-textPrimary, var(--color-texto)); }
.rel-foto-btn:disabled { opacity: .6; cursor: not-allowed; }
.rel-foto-hint { margin: 0; font-size: 11.5px; color: var(--c-textSecondary, var(--color-texto-secundario)); }
`;

// ─── Estado inicial ───
const ESTADO_INICIAL = {
  stockMinimo: '', precioVenta: '', precioOferta: '', usoReceta: false, venta: false, errors: {}, estado: 'pendiente',
  reposProveedor: '', reposCantidad: '', reposVence: '', reposCosto: '', reposErrors: {}, reposEstado: 'pendiente',
};

// ─── Fechas ───
const aISOLocal = (f) =>
  `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
const hoyISO = () => aISOLocal(new Date());
const maxVencISO = () => { const f = new Date(); f.setFullYear(f.getFullYear() + 10); return aISOLocal(f); };

// ─── Utilidades de reposición ───
const reposVacia = (d) =>
  [d.reposProveedor, d.reposCantidad, d.reposVence, d.reposCosto].every((v) => String(v).trim() === '');

const ERRORES_REPOS = { cantidad: 'cantidad', proveedorId: 'proveedor', fechaVencimiento: 'vence', valorUnitario: 'costo', general: 'general' };
function traducirErroresRepos(errores) {
  const salida = {};
  Object.entries(errores ?? {}).forEach(([k, v]) => { salida[ERRORES_REPOS[k] ?? 'general'] = v; });
  return salida;
}

// ─── Foto del producto: se ve la actual y se puede agregar o cambiar (ImagenControl) ───
function FotoProducto({ producto, onSubiendo }) {
  const inputRef = useRef(null);
  const [foto, setFoto]         = useState({ url: producto.imagenUrl ?? '', path: producto.imagenPath ?? '' });
  const [subiendo, setSubiendo] = useState(false);
  const [progreso, setProgreso] = useState(0);
  const [error, setError]       = useState('');

  async function alElegir(e) {
    const archivo = e.target.files?.[0];
    e.target.value = '';
    if (!archivo) return;
    const mensaje = validarImagen(archivo);
    if (mensaje) { setError(mensaje); return; }

    setError('');
    setProgreso(0);
    setSubiendo(true);
    onSubiendo?.(true);
    try {
      const nueva = await actualizarImagenProductoGlobal(producto.id, archivo, foto.path, setProgreso);
      setFoto({ url: nueva.imagenUrl, path: nueva.imagenPath });
    } catch (err) {
      setError(err?.errores?.imagen ?? 'No se pudo guardar la imagen. Intenta nuevamente.');
    } finally {
      setSubiendo(false);
      onSubiendo?.(false);
    }
  }

  return (
    <div className="rel-foto">
      <div className={`rel-foto-img${foto.url ? ' rel-foto-img-ok' : ''}${error ? ' rel-foto-img-error' : ''}`}>
        <ImagenConFallback url={foto.url} alt={producto.nombre} fallback={<FiImage size={28} />} />
      </div>
      {producto.id && (
        <>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={alElegir}
            style={{ display: 'none' }}
          />
          <button type="button" className="rel-foto-btn" disabled={subiendo} onClick={() => inputRef.current?.click()}>
            {subiendo ? `Subiendo… ${progreso}%` : foto.url ? 'Cambiar foto' : 'Agregar foto'}
          </button>
          <p className="rel-foto-hint">JPG, PNG o WebP · máx. {TAMANO_MAX_MB} MB</p>
        </>
      )}
      {error && <p className="rel-error" style={{ margin: 0 }}>{error}</p>}
    </div>
  );
}

// ─── Componente ───
export default function RegistroEnLocalesFlujo({ producto, onTerminar }) {
  const { usuario } = useAuth();
  const localesUsuario = localesAsignados(usuario?.localAsignado || usuario?.local);
  const localesDisponibles = LOCALES_LIST.filter((l) => localesUsuario.includes(l));

  const [paso, setPaso]           = useState('creado');
  const [elegidos, setElegidos]   = useState([]);
  const [porLocal, setPorLocal]   = useState({});
  const [guardando, setGuardando] = useState(false);
  const [proveedoresPorLocal, setProveedoresPorLocal] = useState({});
  const [subiendoFoto, setSubiendoFoto] = useState(false);

  // ─── Proveedores por local ───
  useEffect(() => {
    if (paso !== 'reposicion') return undefined;
    const cancelar = elegidos.map((local) =>
      suscribirProveedoresPorLocal(local, (lista) =>
        setProveedoresPorLocal((prev) => ({ ...prev, [local]: lista.filter((p) => p.activo) }))
      )
    );
    return () => cancelar.forEach((fn) => fn());
  }, [paso, elegidos]);

  if (!producto) return null;

  // ─── Datos del producto y del local ───
  const unSoloLocal = localesDisponibles.length === 1;

  const unidadBase     = unidadBaseDesdeUnidadMedida(producto.unidadMedida);
  const venceProducto  = producto.vence !== false;
  const etiqueta       = etiquetaUnidadIngreso(unidadBase);
  const esFraccionable = unidadBase === 'g' || unidadBase === 'ml';

  const datosLocal = (local) => porLocal[local] ?? ESTADO_INICIAL;
  const actualizarLocal = (local, cambios) =>
    setPorLocal((prev) => ({ ...prev, [local]: { ...(prev[local] ?? ESTADO_INICIAL), ...cambios } }));

  // ─── Navegación entre pasos ───
  function continuarDesdeCreado() {
    if (unSoloLocal) {
      setElegidos([localesDisponibles[0]]);
      setPaso('formularios');
    } else {
      setPaso('selector');
    }
  }

  function alternarLocal(local) {
    setElegidos((prev) => (prev.includes(local) ? prev.filter((l) => l !== local) : [...prev, local]));
  }

  // ─── Registro en locales ───
  async function guardarTodos() {
    setGuardando(true);
    let fallo = false;
    for (const local of elegidos) {
      const d = datosLocal(local);
      if (d.estado === 'ok') continue;
      actualizarLocal(local, { estado: 'guardando', errors: {} });
      try {
        await crearProductoEnLocal(local, producto.id, {
          stockMinimo: convertirACantidadBase(d.stockMinimo, unidadBase),
          precioVenta: d.precioVenta,
          oferta: d.precioOferta,
          usoReceta: d.usoReceta,
          venta: d.venta,
        });
        actualizarLocal(local, { estado: 'ok' });
      } catch (err) {
        fallo = true;
        actualizarLocal(local, {
          estado: 'pendiente',
          errors: err?.errores ?? { general: 'No se pudo guardar en este local. Intenta nuevamente.' },
        });
      }
    }
    setGuardando(false);
    if (!fallo) setPaso('reposicion');
  }

  // ─── Registro de reposiciones ───
  const hayReposicion = elegidos.some((l) => !reposVacia(datosLocal(l)));

  async function guardarReposiciones() {
    let invalido = false;
    for (const local of elegidos) {
      const d = datosLocal(local);
      if (d.reposEstado === 'ok' || reposVacia(d)) continue;
      const errs = {};
      const cant = Number(d.reposCantidad);
      const costo = Number(d.reposCosto);
      if (!d.reposProveedor) errs.proveedor = 'Selecciona un proveedor';
      if (!Number.isFinite(cant) || cant <= 0) errs.cantidad = 'Ingresa una cantidad mayor a 0';
      if (!venceProducto) { /* no vence: sin fecha */ }
      else if (!d.reposVence) errs.vence = 'La fecha de vencimiento es obligatoria';
      else if (d.reposVence < hoyISO()) errs.vence = 'La fecha de vencimiento no puede ser anterior a hoy';
      if (!Number.isFinite(costo) || costo <= 0) errs.costo = 'Ingresa el costo total (mayor a 0)';
      if (Object.keys(errs).length) { invalido = true; actualizarLocal(local, { reposErrors: errs }); }
    }
    if (invalido) return;

    setGuardando(true);
    let fallo = false;
    for (const local of elegidos) {
      const d = datosLocal(local);
      if (d.reposEstado === 'ok' || reposVacia(d)) continue;
      actualizarLocal(local, { reposEstado: 'guardando', reposErrors: {} });
      try {
        const cantidadBase = Number(convertirACantidadBase(d.reposCantidad, unidadBase));
        await registrarMovimientoStock({
          local,
          idProducto: producto.id,
          tipoMovimiento: 'reposicion',
          cantidad: cantidadBase,
          unidadBase,
          proveedorId: d.reposProveedor,
          fechaVencimiento: venceProducto ? d.reposVence : undefined,
          requiereVencimiento: venceProducto,
          valorUnitario: Number(d.reposCosto) / cantidadBase,
          usuario,
        });
        actualizarLocal(local, { reposEstado: 'ok' });
      } catch (err) {
        fallo = true;
        actualizarLocal(local, {
          reposEstado: 'pendiente',
          reposErrors: err?.errores
            ? traducirErroresRepos(err.errores)
            : { general: 'No se pudo registrar la reposición en este local. Intenta nuevamente.' },
        });
      }
    }
    setGuardando(false);
    if (!fallo) setPaso('listo');
  }

  // ─── Utilidades de presentación ───
  function listarLocales(locales) {
    const nombres = locales.map((l) => LOCAL_LABELS[l] ?? l);
    if (nombres.length <= 1) return nombres.join('');
    return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
  }

  const overlay = (children, ancho = 460) => (
    <div className="rel-overlay">
      <style>{CSS}</style>
      <div className="rel-card" style={{ maxWidth: ancho }} role="dialog" aria-modal="true">
        {children}
      </div>
    </div>
  );

  // ─── Paso 1: producto creado ───
  if (paso === 'creado') {
    const codigo = producto.codigoBarra;
    let svgBarras = null;
    try {
      if (producto.esGranel && esCode128B(codigo)) svgBarras = svgCode128(codigo);
      else svgBarras = svgCodigoComercial(codigo) ?? (esCode128B(codigo) ? svgCode128(codigo) : null);
    } catch {
      svgBarras = null;
    }
    return overlay(
      <>
        <div style={{ textAlign: 'center', padding: '12px 0 8px' }}>
          <FiCheckCircle size={36} color="var(--color-exito)" />
          <h2 className="rel-title" style={{ marginTop: 10 }}>Producto creado</h2>
          <FotoProducto producto={producto} onSubiendo={setSubiendoFoto} />
          <p style={{ margin: '6px 0 4px', fontWeight: 600, fontSize: 14 }}>{producto.nombre}</p>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--c-textSecondary, var(--color-texto-secundario))' }}>
            Código de barras
          </p>
          <p style={{ margin: '2px 0 0', fontSize: 22, fontWeight: 700, letterSpacing: 1, fontFamily: 'monospace' }}>
            {producto.codigoBarra}
          </p>
          {svgBarras && (
            <div
              style={{ width: 240, maxWidth: '100%', margin: '10px auto 0', background: '#fff', borderRadius: 6, overflow: 'hidden' }}
              dangerouslySetInnerHTML={{ __html: svgBarras }}
            />
          )}
          {producto.esGranel && (
            <p className="rel-hint" style={{ marginTop: 8, marginBottom: 0 }}>
              Código interno (Code 128) para producto a granel. Imprímelo desde “Códigos de barras (granel)”.
            </p>
          )}
        </div>
        <div className="rel-actions">
          <button type="button" className="rel-btn rel-btn-primary" onClick={continuarDesdeCreado} disabled={subiendoFoto}>
            Aceptar
          </button>
        </div>
      </>
    );
  }

  // ─── Paso 2: selección de locales ───
  if (paso === 'selector') {
    return overlay(
      <>
        <div className="rel-row">
          <h2 className="rel-title">¿En qué locales lo registras?</h2>
          <button type="button" className="rel-close" onClick={onTerminar} aria-label="Cerrar"><FiX size={20} /></button>
        </div>
        <p className="rel-hint">
          Puedes elegir varios y completar los datos de cada uno al mismo tiempo. Si prefieres hacerlo después,
          usa “+ Registrar producto” dentro de Gestión de productos de cada local.
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {localesDisponibles.map((local) => (
            <button
              key={local}
              type="button"
              onClick={() => alternarLocal(local)}
              className={`rel-chip ${elegidos.includes(local) ? 'rel-chip-on' : ''}`}
            >
              {LOCAL_LABELS[local]}
            </button>
          ))}
        </div>
        <div className="rel-actions">
          <button type="button" className="rel-btn" onClick={onTerminar}>Ahora no</button>
          <button
            type="button"
            className="rel-btn rel-btn-primary"
            disabled={elegidos.length === 0}
            onClick={() => setPaso('formularios')}
          >
            Continuar ({elegidos.length})
          </button>
        </div>
      </>
    );
  }

  // ─── Paso 4: confirmación ───
  if (paso === 'listo') {
    const atodos = elegidos.length === LOCALES_LIST.length;
    const conRepos = elegidos.filter((l) => datosLocal(l).reposEstado === 'ok');
    return (
      <AvisoCentral
        aviso={{
          tipo: 'exito',
          titulo: atodos ? 'Asignado a todos los locales' : (elegidos.length === 1 ? 'Asignado al local' : 'Asignado a los locales'),
          texto: `“${producto.nombre}” se asignó ${atodos ? 'a todos los locales' : `a ${listarLocales(elegidos)}`}.`
            + (conRepos.length > 0 ? ` Reposición registrada en ${listarLocales(conRepos)}.` : ''),
        }}
        onAceptar={onTerminar}
      />
    );
  }

  // ─── Paso 3b: reposición por local ───
  if (paso === 'reposicion') {
    return overlay(
      <>
        <div className="rel-row">
          <h2 className="rel-title">Reposición de “{producto.nombre}”</h2>
          <button type="button" className="rel-close" onClick={() => setPaso('listo')} aria-label="Omitir" disabled={guardando}>
            <FiX size={20} />
          </button>
        </div>
        <p className="rel-hint">
          El producto ya quedó registrado con stock 0. Ingresa la compra que repones en cada local; las cards que dejes
          vacías se omiten y podrás reponerlas después.
        </p>

        <div className="rel-grid">
          {elegidos.map((local) => {
            const d = datosLocal(local);
            const bloqueado = d.reposEstado === 'ok' || guardando;
            const proveedores = proveedoresPorLocal[local];
            const sinProveedores = Array.isArray(proveedores) && proveedores.length === 0;
            return (
              <div key={local} className={`rel-local ${d.reposEstado === 'ok' ? 'rel-local-ok' : ''}`}>
                <p className="rel-local-title">
                  {LOCAL_LABELS[local]}
                  {d.reposEstado === 'ok' && <span style={{ color: 'var(--color-exito-texto)', fontWeight: 600 }}> · Repuesto ✓</span>}
                </p>

                <div className="rel-field">
                  <label className="rel-label" htmlFor={`repo-prov-${local}`}>Proveedor</label>
                  <select
                    id={`repo-prov-${local}`}
                    className={`rel-input ${d.reposErrors.proveedor ? 'rel-input-error' : ''}`}
                    disabled={bloqueado || !proveedores || sinProveedores}
                    value={d.reposProveedor}
                    onChange={(e) => actualizarLocal(local, {
                      reposProveedor: e.target.value,
                      reposErrors: { ...d.reposErrors, proveedor: undefined },
                    })}
                  >
                    <option value="">{!proveedores ? 'Cargando...' : 'Selecciona un proveedor'}</option>
                    {(proveedores ?? []).map((p) => (
                      <option key={p.id} value={p.id}>{nombreProveedor(p)}</option>
                    ))}
                  </select>
                  {sinProveedores && (
                    <p className="rel-error">Este local no tiene proveedores activos. Asigna uno desde Proveedores para reponer aquí.</p>
                  )}
                  {d.reposErrors.proveedor && <p className="rel-error">{d.reposErrors.proveedor}</p>}
                </div>

                <div className="rel-field">
                  <label className="rel-label" htmlFor={`repo-cant-${local}`}>Cantidad a reponer ({etiqueta})</label>
                  <input
                    id={`repo-cant-${local}`}
                    className={`rel-input ${d.reposErrors.cantidad ? 'rel-input-error' : ''}`}
                    type="text"
                    inputMode="decimal"
                    disabled={bloqueado}
                    value={d.reposCantidad}
                    placeholder={esFraccionable ? 'Ej: 10' : 'Ej: 24'}
                    onChange={(e) => actualizarLocal(local, {
                      reposCantidad: esFraccionable ? e.target.value.replace(/[^\d.]/g, '') : e.target.value.replace(/\D/g, ''),
                      reposErrors: { ...d.reposErrors, cantidad: undefined },
                    })}
                  />
                  {d.reposErrors.cantidad && <p className="rel-error">{d.reposErrors.cantidad}</p>}
                </div>

                {venceProducto && (
                  <div className="rel-field">
                    <label className="rel-label" htmlFor={`repo-venc-${local}`}>Fecha de vencimiento</label>
                    <input
                      id={`repo-venc-${local}`}
                      className={`rel-input ${d.reposErrors.vence ? 'rel-input-error' : ''}`}
                      type="date"
                      min={hoyISO()}
                      max={maxVencISO()}
                      disabled={bloqueado}
                      value={d.reposVence}
                      onChange={(e) => actualizarLocal(local, {
                        reposVence: e.target.value,
                        reposErrors: { ...d.reposErrors, vence: undefined },
                      })}
                    />
                    {d.reposErrors.vence && <p className="rel-error">{d.reposErrors.vence}</p>}
                  </div>
                )}

                <div className="rel-field">
                  <label className="rel-label" htmlFor={`repo-costo-${local}`}>Costo total de la compra ($)</label>
                  <input
                    id={`repo-costo-${local}`}
                    className={`rel-input ${d.reposErrors.costo ? 'rel-input-error' : ''}`}
                    type="text"
                    inputMode="numeric"
                    disabled={bloqueado}
                    value={d.reposCosto}
                    placeholder="Ej: 15000"
                    onChange={(e) => actualizarLocal(local, {
                      reposCosto: e.target.value.replace(/\D/g, ''),
                      reposErrors: { ...d.reposErrors, costo: undefined },
                    })}
                  />
                  {d.reposErrors.costo && <p className="rel-error">{d.reposErrors.costo}</p>}
                </div>

                {d.reposErrors.general && <p className="rel-error">{d.reposErrors.general}</p>}
              </div>
            );
          })}
        </div>

        <div className="rel-actions">
          <button type="button" className="rel-btn" onClick={() => setPaso('listo')} disabled={guardando}>
            Omitir por ahora
          </button>
          <button
            type="button"
            className="rel-btn rel-btn-primary"
            onClick={guardarReposiciones}
            disabled={guardando || !hayReposicion}
          >
            {guardando ? 'Registrando...' : 'Registrar reposición'}
          </button>
        </div>
      </>,
      elegidos.length > 1 ? 1000 : 460
    );
  }

  // ─── Paso 3: formulario por local ───
  return overlay(
    <>
      <div className="rel-row">
        <h2 className="rel-title">Registrar “{producto.nombre}”</h2>
        <button type="button" className="rel-close" onClick={onTerminar} aria-label="Cerrar" disabled={guardando}>
          <FiX size={20} />
        </button>
      </div>
      <p className="rel-hint">
        El stock actual parte en 0 en cada local. Completa los valores propios de cada uno.
      </p>

      <div className="rel-grid">
        {elegidos.map((local) => {
          const d = datosLocal(local);
          const bloqueado = d.estado === 'ok' || guardando;
          return (
            <div key={local} className={`rel-local ${d.estado === 'ok' ? 'rel-local-ok' : ''}`}>
              <p className="rel-local-title">
                {LOCAL_LABELS[local]}
                {d.estado === 'ok' && <span style={{ color: 'var(--color-exito-texto)', fontWeight: 600 }}> · Registrado ✓</span>}
              </p>

              <div className="rel-field">
                <label className="rel-label" htmlFor={`min-${local}`}>Stock mínimo ({etiqueta})</label>
                <input
                  id={`min-${local}`}
                  className={`rel-input ${d.errors.stockMinimo ? 'rel-input-error' : ''}`}
                  type="text"
                  inputMode="decimal"
                  disabled={bloqueado}
                  value={d.stockMinimo}
                  placeholder={esFraccionable ? 'Ej: 5' : 'Ej: 20'}
                  onChange={(e) => actualizarLocal(local, {
                    stockMinimo: esFraccionable ? e.target.value.replace(/[^\d.]/g, '') : e.target.value.replace(/\D/g, ''),
                    errors: { ...d.errors, stockMinimo: undefined },
                  })}
                />
                {d.errors.stockMinimo && <p className="rel-error">{d.errors.stockMinimo}</p>}
              </div>

              <div className="rel-field">
                <label className="rel-label" htmlFor={`precio-${local}`}>
                  {esFraccionable ? `Precio por ${etiqueta} ($)` : 'Precio de venta ($)'}
                </label>
                <input
                  id={`precio-${local}`}
                  className={`rel-input ${d.errors.precioVenta ? 'rel-input-error' : ''}`}
                  type="text"
                  inputMode="numeric"
                  disabled={bloqueado}
                  value={d.precioVenta}
                  placeholder="Ej: 1290"
                  onChange={(e) => actualizarLocal(local, {
                    precioVenta: e.target.value.replace(/\D/g, ''),
                    errors: { ...d.errors, precioVenta: undefined },
                  })}
                />
                {d.errors.precioVenta && <p className="rel-error">{d.errors.precioVenta}</p>}
              </div>

              <div className="rel-field">
                <label className="rel-label" htmlFor={`oferta-${local}`}>
                  {esFraccionable ? `Precio de oferta por ${etiqueta} ($)` : 'Precio de oferta ($)'} (opcional)
                </label>
                <input
                  id={`oferta-${local}`}
                  className={`rel-input ${d.errors.oferta ? 'rel-input-error' : ''}`}
                  type="text"
                  inputMode="numeric"
                  disabled={bloqueado}
                  value={d.precioOferta}
                  placeholder="Ej: 990"
                  onChange={(e) => actualizarLocal(local, {
                    precioOferta: e.target.value.replace(/\D/g, ''),
                    errors: { ...d.errors, oferta: undefined },
                  })}
                />
                {d.errors.oferta
                  ? <p className="rel-error">{d.errors.oferta}</p>
                  : <p className="rel-hint" style={{ margin: '6px 0 0', fontSize: 12 }}>
                      Podrás definirlo y activarlo más adelante desde el detalle del producto. La oferta queda desactivada.
                    </p>}
              </div>

              <div className="rel-switch-row">
                <span className="rel-switch-text">Se usa como ingrediente</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={d.usoReceta}
                  aria-label="Se usa como ingrediente"
                  className={`rel-switch ${d.usoReceta ? 'rel-switch-on' : ''}`}
                  disabled={bloqueado}
                  onClick={() => actualizarLocal(local, { usoReceta: !d.usoReceta, venta: false })}
                />
              </div>

              {d.usoReceta && (
                <>
                  {producto.unidadMedida === 'unidad' && (
                    <p className="rel-hint" style={{ margin: '0 0 10px' }}>
                      {Number(producto.contenidoPorUnidad) > 0
                        ? `Contenido por unidad (definido en el catálogo): ${formatearCantidadBase(producto.contenidoPorUnidad, producto.unidadContenido)}.`
                        : 'Sin contenido por unidad en el catálogo: los productos elaborados lo usarán por unidad.'}
                    </p>
                  )}
                  <div className="rel-switch-row">
                    <span className="rel-switch-text">
                      Disponible para la venta
                      <span className="rel-switch-sub">Opcional: mostrarlo también en caja</span>
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={d.venta}
                      aria-label="Disponible para la venta"
                      className={`rel-switch ${d.venta ? 'rel-switch-on' : ''}`}
                      disabled={bloqueado}
                      onClick={() => actualizarLocal(local, { venta: !d.venta })}
                    />
                  </div>
                  <div className="rel-alert" role="note">
                    <div><strong>Uso como ingrediente activado:</strong> podrás asignarlo como ingrediente en los productos elaborados y su stock se descontará al vender esos productos elaborados.</div>
                    <div style={{ marginTop: 4 }}>
                      {d.venta
                        ? <><strong>Venta activada:</strong> además se mostrará en la caja para venderlo directamente.</>
                        : <><strong>Venta desactivada:</strong> no aparecerá en la caja. Podrás activarla después desde el detalle del producto.</>}
                    </div>
                  </div>
                </>
              )}

              {d.errors.general && <p className="rel-error">{d.errors.general}</p>}
            </div>
          );
        })}
      </div>

      <div className="rel-actions">
        <button type="button" className="rel-btn" onClick={onTerminar} disabled={guardando}>
          Cancelar
        </button>
        <button type="button" className="rel-btn rel-btn-primary" onClick={guardarTodos} disabled={guardando}>
          {guardando ? 'Asignando...' : `Asignar a ${elegidos.length} ${elegidos.length === 1 ? 'local' : 'locales'}`}
        </button>
      </div>
    </>,
    elegidos.length > 1 ? 1000 : 460
  );
}