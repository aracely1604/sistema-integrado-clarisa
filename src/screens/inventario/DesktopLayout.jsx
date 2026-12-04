import { useState, useEffect } from 'react';
import {
  FiChevronDown, FiBox, FiBookOpen, FiTruck, FiFileText,
  FiUserPlus, FiArrowLeft, FiAlertTriangle, FiCheckCircle, FiPlusCircle, FiPrinter,
} from 'react-icons/fi';

import { useNavigate } from 'react-router-dom';
import { useAuth, localesAsignados } from '../../controllers/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import SessionWarningBanner from '../../controllers/SessionWarningBanner';
import {
  ModalGestionProveedores, ModalRegistrarProductoGlobal, ModalRecetaGlobal, AvisosFlotantes,
} from './DetalleModals';
import GestionProductosModal from './GestionProductosModal';
import GestionRecetasModal from './GestionRecetasModal';

import { ToggleSwitch } from './InventarioShared';
import { resumenEstadoLocal, crearFiltroInactivos } from './AlertasInventarioShared';
import { FloatingReporte, FloatingSheet } from './FloatingSheet';
import DesktopInventarioView from './DesktopInventarioView';
import { LOCAL_LABELS, LOCALES_LIST, HOY_IDX } from './inventarioData';
import { getLevel, getVencLevel } from './inventarioHelpers';
import { useInventarioAlertas } from './useInventarioAlertas';
import { useProveedoresLocal } from './useProveedoresLocal';
import { LOCAL_ICON_COMPONENTS } from './localIcons';

import ReporteRentabilidad from './ReporteRentabilidad';
import CodigosBarrasGranel from './CodigosBarrasGranel';

import '../../css/DesktopLayout.css';

// ─── Constantes ───
const RUTA_PORTAL = '/portal';

// ─── Componente ───
export default function DesktopLayout({ state, actions }) {
  const { usuario } = useAuth();
  const navigate = useNavigate();
  const { colors, isDark, toggle } = useTheme();

  // ─── Estado ───
  const [reporteModal,    setReporteModal]    = useState(false);
  const [proveedoresGlobalVisible, setProveedoresGlobalVisible] = useState(false);
  const [modalProductoGlobal, setModalProductoGlobal] = useState(false);
  const [modalProductosGestion, setModalProductosGestion] = useState(null);
  const [modalRecetasGestion,   setModalRecetasGestion]   = useState(null);
  const [modalRecetaGlobalVisible, setModalRecetaGlobalVisible] = useState(false);

  const [reporteRentabilidadVisible, setReporteRentabilidadVisible] = useState(false);
  const [codigosGranelVisible, setCodigosGranelVisible] = useState(false);

  const {
    activeLocal, modalStock, modalVenc, modalProv, modalNuevoProv,
    recetasData, productosData, inventarioReciente,
    visitanHoyVisible, visitanHoyDismissedToday,
  } = state;
  const {
    setActiveLocal, setModalStock, setModalVenc, setModalProv,
    setModalNuevoProv, handleGuardarProveedor, setRecetasData, setProductosData,
    setVisitanHoyVisible, setVisitanHoyDismissedToday,
  } = actions;

  const proveedores = useProveedoresLocal(activeLocal);

  const [localExpanded, setLocalExpanded] = useState(activeLocal);
  const [localDelModal, setLocalDelModal] = useState(activeLocal);

  // ─── Permisos según rol ───
  const esCajero       = usuario?.rol === 'cajero';
  const esSupervisor   = usuario?.rol === 'supervisor';
  const localesUsuario = localesAsignados(usuario?.localAsignado || usuario?.local);
  const localesVisibles = LOCALES_LIST.filter(l => localesUsuario.includes(l));

  const SIDEBAR_SUBITEMS = esCajero
    ? [
        { id: 'inventario',  label: 'Inventario',  icon: FiBox },
        { id: 'proveedores', label: 'Proveedores', icon: FiTruck },
      ]
    : [
        { id: 'inventario',  label: 'Inventario',  icon: FiBox },
        { id: 'recetas',     label: 'Asignación de ingredientes', icon: FiBookOpen },
        { id: 'proveedores', label: 'Proveedores', icon: FiTruck },
        ...(esSupervisor ? [] : [{ id: 'reporte', label: 'Reporte', icon: FiFileText }]),
      ];

  const inicialesUsuario = (usuario?.nombre ?? '')
    .split(' ').slice(0, 2).map(w => w[0] ?? '').join('').toUpperCase() || '?';
  const rolLabel = {
    supervisor: 'Supervisor',
    administrador:   'Administrador',
    cajero:  'Cajero',
    gerente: 'Gerente',
  }[usuario?.rol] ?? (usuario?.rol ?? '');

  // ─── Alertas e indicadores del local ───
  const alertas = useInventarioAlertas(activeLocal);
  const { estaInactivo } = crearFiltroInactivos(alertas.productosLocal);
  const stockLocal = alertas.stockData.filter(i => !estaInactivo(i));
  const vencLocal  = alertas.vencimientosData.filter(i => !estaInactivo(i));

  const estadoLocal = resumenEstadoLocal(stockLocal, vencLocal);

  const provLocal = proveedores.filter(p => p.locales.includes(activeLocal));
  const provHoy   = provLocal.filter(p => p.dias.includes(HOY_IDX));

  // ─── Recordatorio de proveedores ───
  useEffect(() => {
    if (provHoy.length > 0 && !visitanHoyDismissedToday) {
      setVisitanHoyVisible(true);
    } else {
      setVisitanHoyVisible(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLocal, provHoy.length, visitanHoyDismissedToday]);

  // ─── Variables CSS de tema ───
  const themeVars = {
    '--c-bg': colors.bg,
    '--c-surface': colors.surface,
    '--c-surface2': colors.surface2,
    '--c-border': colors.border,
    '--c-textPrimary': colors.textPrimary,
    '--c-textSecondary': colors.textSecondary,
    '--c-placeholder': colors.placeholder,
    '--c-btnBg': colors.btnBg,
    '--c-btnText': colors.btnText,
    '--c-accentText': colors.accentText,
  };

  // ─── Render ───
  return (
    <div className="dl-screen" style={themeVars}>

      {/* ─── Sidebar ─── */}
      <div className="dl-sidebar">

        {/* ─── Marca ─── */}
        <div className="dl-sb-section dl-sb-brand">
          <p className="dl-sb-brand-title">Dashboard</p>
          <p className="dl-sb-brand-sub">
            Operacional · {localesVisibles.length} {localesVisibles.length === 1 ? 'local' : 'locales'}
          </p>
        </div>

        {/* ─── Perfil ─── */}
        <div className="dl-sb-profile">
          <div className="dl-sb-avatar">{inicialesUsuario}</div>
          <div className="dl-sb-profile-info">
            <p className="dl-sb-profile-name">{usuario.nombre}</p>
            <p className="dl-sb-profile-role">{rolLabel}</p>
          </div>
        </div>

        <div className="dl-sb-scroll">

          {/* ─── Selector de local con subitems ─── */}
          <div data-tour="inv-local" className="dl-sb-locales" style={{ paddingTop: 12 }}>
            <p className="dl-sb-sec-label" style={{ padding: '0 12px', marginBottom: 6 }}>LOCAL ACTIVO</p>
            {localesVisibles.map(local => {
              const isActive   = activeLocal === local;
              const isExpanded = localExpanded === local;
              const LocalIcon  = LOCAL_ICON_COMPONENTS[local];
              return (
                <div key={local}>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveLocal(local);
                      setLocalExpanded(isExpanded ? null : local);
                    }}
                    className={`dl-sb-local-btn ${isActive ? `dl-sb-local-btn-active dl-local-${local}` : ''}`}
                  >
                    <span className={`dl-sb-local-dot ${isActive ? `dl-local-dot-${local}` : ''}`} />
                    <LocalIcon size={14} />
                    <span className="dl-sb-local-label">{LOCAL_LABELS[local]}</span>
                    <FiChevronDown size={12} className={`dl-sb-chevron ${isExpanded ? 'dl-sb-chevron-open' : ''}`} />
                  </button>

                  <div
                    className={`dl-subitems-collapse ${isExpanded ? 'dl-subitems-collapse-open' : ''}`}
                    aria-hidden={!isExpanded}
                  >
                    <div className="dl-subitems-wrap">
                      {SIDEBAR_SUBITEMS.map(sub => {
                        const SubIcon = sub.icon;
                        return (
                          <button
                            type="button"
                            key={sub.id}
                            onClick={() => {
                              if (sub.id === 'inventario') {
                                setModalProductosGestion({ local, autoAbrirRegistro: false });
                              } else if (sub.id === 'recetas') {
                                setModalRecetasGestion({ local });
                              } else if (sub.id === 'proveedores') {
                                setLocalDelModal(local);
                                setModalNuevoProv(true);
                              } else if (sub.id === 'reporte') {
                                setLocalDelModal(local);
                                setReporteModal(true);
                              }
                            }}
                            className="dl-subitem"
                          >
                            <SubIcon size={12} />
                            <span>{sub.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

        </div>

        {/* ─── Fondo sidebar ─── */}
        <div data-tour="inv-acciones" className="dl-sb-bottom">
          <button
            type="button"
            className="dl-sb-bottom-btn"
            onClick={() => setModalProductoGlobal(true)}
          >
            <FiPlusCircle size={13} />
            <span>Registrar producto</span>
          </button>

          <button
            type="button"
            className="dl-sb-bottom-btn"
            onClick={() => setCodigosGranelVisible(true)}
          >
            <FiPrinter size={13} />
            <span>Códigos de barras (granel)</span>
          </button>

          {!esCajero && (
            <button
              type="button"
              className="dl-sb-bottom-btn"
              onClick={() => setModalRecetaGlobalVisible(true)}
            >
              <FiBookOpen size={13} />
              <span>Registrar producto elaborado</span>
            </button>
          )}

          <button type="button" className="dl-sb-bottom-btn" onClick={() => setProveedoresGlobalVisible(true)}>
            <FiUserPlus size={13} />
            <span>Gestionar proveedores</span>
          </button>

          {/* ─── Modo oscuro con toggle ─── */}
          <div className="dl-sb-bottom-btn dl-sb-bottom-btn-between">
            <span className="dl-sb-bottom-btn-label">
              {isDark ? '🌙' : '☀️'} Modo oscuro
            </span>
            <ToggleSwitch value={isDark} onToggle={toggle} />
          </div>

          <button
            type="button"
            className="dl-sb-bottom-btn"
            onClick={() => navigate(RUTA_PORTAL)}
          >
            <FiArrowLeft size={13} />
            <span>Volver al portal</span>
          </button>

          <ModalRegistrarProductoGlobal
            visible={modalProductoGlobal}
            onClose={() => setModalProductoGlobal(false)}
            onAbrirInventario={({ local, accion, codigo }) => setModalProductosGestion({
              local,
              autoAbrirRegistro: accion === 'registrar',
              autoAbrirStock: accion === 'stock',
              codigoInicial: codigo,
              nonce: Date.now(),
            })}
          />
          <ModalGestionProveedores
            visible={proveedoresGlobalVisible}
            onClose={() => setProveedoresGlobalVisible(false)}
          />
          <ModalRecetaGlobal
            visible={modalRecetaGlobalVisible}
            onClose={() => setModalRecetaGlobalVisible(false)}
          />
        </div>
      </div>

      {/* ─── Main ─── */}
      <div className="dl-main">

        {/* ─── Topbar ─── */}
        <div className="dl-topbar">
          <div>
            <p className="dl-topbar-title">{LOCAL_LABELS[activeLocal]}</p>
            <p className="dl-topbar-sub">
              Inventario y Asignación de ingredientes · Dashboard general
            </p>
          </div>
          <div data-tour="inv-alertas" className="dl-topbar-badges">
            <span
              className="dl-topbar-badge"
              role="status"
              title={estadoLocal.detalle}
              aria-label={`Estado de ${LOCAL_LABELS[activeLocal]}: ${estadoLocal.texto}. ${estadoLocal.detalle}`}
              style={{ backgroundColor: estadoLocal.bg, color: estadoLocal.color }}
            >
              <estadoLocal.Icono size={11} />
              {estadoLocal.texto}
            </span>
          </div>
        </div>

        <SessionWarningBanner />

        {/* ─── Contenido ─── */}
        <DesktopInventarioView
          activeLocal={activeLocal}
          alertas={alertas}
          proveedores={proveedores}
          recetasData={recetasData}
          productosData={productosData}
          inventarioReciente={inventarioReciente}
          modalStock={modalStock}         setModalStock={setModalStock}
          modalVenc={modalVenc}           setModalVenc={setModalVenc}
          modalProv={modalProv}           setModalProv={setModalProv}
          modalNuevoProv={modalNuevoProv} setModalNuevoProv={setModalNuevoProv}
          handleGuardarProveedor={handleGuardarProveedor}
          setRecetasData={setRecetasData}
          setProductosData={setProductosData}
          visitanHoyVisible={visitanHoyVisible}
          setVisitanHoyVisible={setVisitanHoyVisible}
          visitanHoyDismissedToday={visitanHoyDismissedToday}
          setVisitanHoyDismissedToday={setVisitanHoyDismissedToday}
        />
      </div>

      {/* ─── Avisos flotantes ─── */}
      <AvisosFlotantes avisos={alertas.avisos} onDescartar={alertas.descartarAviso} />

      <FloatingReporte
        visible={reporteModal}
        onClose={() => setReporteModal(false)}
        activeLocal={localDelModal}
        localLabels={LOCAL_LABELS}
        onGenerarReporteRentabilidad={() => {
          setReporteModal(false);
          setReporteRentabilidadVisible(true);
        }}
      />

      {reporteRentabilidadVisible && (
        <FloatingSheet
          visible={reporteRentabilidadVisible}
          onClose={() => setReporteRentabilidadVisible(false)}
          title="Reporte de rentabilidad"
        >
          <ReporteRentabilidad
            activeLocal={localDelModal}
            localLabels={LOCAL_LABELS}
          />
        </FloatingSheet>
      )}

      {codigosGranelVisible && (
        <FloatingSheet
          visible={codigosGranelVisible}
          onClose={() => setCodigosGranelVisible(false)}
          title="Códigos de barras · productos a granel"
        >
          <CodigosBarrasGranel />
        </FloatingSheet>
      )}

      {modalProductosGestion && (
        <GestionProductosModal
          key={`${modalProductosGestion.local}-${modalProductosGestion.nonce ?? 0}`}
          onClose={() => setModalProductosGestion(null)}
          local={modalProductosGestion.local}
          localLabel={LOCAL_LABELS[modalProductosGestion.local]}
          autoAbrirRegistro={modalProductosGestion.autoAbrirRegistro}
          autoAbrirStock={modalProductosGestion.autoAbrirStock}
          codigoInicial={modalProductosGestion.codigoInicial}
        />
      )}

      {modalRecetasGestion && (
        <GestionRecetasModal
          onClose={() => setModalRecetasGestion(null)}
          local={modalRecetasGestion.local}
          localLabel={LOCAL_LABELS[modalRecetasGestion.local]}
        />
      )}
    </div>
  );
}