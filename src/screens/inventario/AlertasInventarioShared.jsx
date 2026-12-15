import { FiSlash, FiInfo, FiChevronRight, FiAlertTriangle, FiCheckCircle, FiPackage } from 'react-icons/fi';
import { getLevel, getVencLevel, formatearPrecio } from './inventarioHelpers';
import ImagenConFallback, { FOTO_CUBRE } from '../../components/ImagenConFallback';

// ─── Etiqueta "Desactivado" (producto con activo:false) ───
export function EtiquetaDesactivado({ style }) {
  return (
    <span
      style={{
        display: 'inline-block', marginLeft: 6, padding: '1px 6px', borderRadius: 999,
        fontSize: 10, fontWeight: 600, letterSpacing: 0.2, verticalAlign: 'middle',
        background: 'rgba(128,128,128,.18)', color: 'var(--c-textSecondary)',
        border: '1px solid var(--c-border, rgba(128,128,128,.25))', ...style,
      }}
    >
      Desactivado
    </span>
  );
}

// ─── Detección de productos desactivados ───
export function crearFiltroInactivos(productosLocal) {
  const inactivosIds = new Set((productosLocal ?? []).filter(p => p?.activo === false).map(p => p.id));
  const estaInactivo = (i) => i?.activo === false || inactivosIds.has(i?.id);
  const marcarInactivos = (lista) => (lista ?? []).map(i => ({ ...i, inactivo: estaInactivo(i) }));
  return { inactivosIds, estaInactivo, marcarInactivos };
}

// ─── Subsección ───
export function Subseccion({ titulo, cantidad, color, textoVacio, claseLista = 'div-list-gap', children }) {
  return (
    <div style={{ marginTop: 14 }}>
      <div
        style={{
          display: 'flex', alignItems: 'center', gap: 6, paddingBottom: 6, marginBottom: 8,
          borderBottom: '1px solid var(--c-border, rgba(128,128,128,.25))',
        }}
      >
        <span style={{ width: 8, height: 8, borderRadius: '50%', background: color, flexShrink: 0 }} />
        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-textPrimary)' }}>{titulo}</span>
        <span style={{ fontSize: 11, color: 'var(--c-textSecondary)' }}>· {cantidad}</span>
      </div>
      {cantidad === 0
        ? <p style={{ fontSize: 12, margin: 0, color: 'var(--c-placeholder, #B0ADA8)' }}>{textoVacio}</p>
        : <div className={claseLista}>{children}</div>}
    </div>
  );
}

// ─── Fila de stock con vencimiento ───
export function FilaStockConVencimiento({ vencido, onAbrir, children }) {
  const c = vencido
    ? { bg: 'var(--color-peligro-fondo)', border: '#F5A6A6', text: 'var(--color-peligro-texto)', Icono: FiSlash, label: 'Reposición no disponible' }
    : { bg: 'var(--color-aviso-fondo)', border: '#FAC775', text: 'var(--color-aviso-texto)', Icono: FiInfo,  label: 'Recomendación disponible' };
  return (
    <div>
      <div style={vencido ? { opacity: 0.5, filter: 'grayscale(0.4)' } : undefined}>{children}</div>
      <button
        type="button"
        onClick={onAbrir}
        aria-label={`${c.label}. Presiona para ver el detalle`}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 5, marginTop: 5, padding: '3px 8px 3px 7px',
          borderRadius: 999, background: c.bg, border: `1px solid ${c.border}`, color: c.text,
          fontSize: 11, fontWeight: 600, cursor: 'pointer',
        }}
      >
        <c.Icono size={12} />
        <span>{c.label}</span>
        <span style={{ fontWeight: 400, opacity: 0.8 }}>· presiona para ver</span>
        <FiChevronRight size={12} />
      </button>
    </div>
  );
}

// ─── Título con ayuda ───
export function TituloConAyuda({ titulo, className = 'div-section-label' }) {
  return (
    <div>
      <span className={className}>{titulo}</span>
      <div style={{ fontSize: 11, marginTop: 2, color: 'var(--c-textSecondary)' }}>
        Presiona en las alertas para más información
      </div>
    </div>
  );
}

// ─── Resumen de estado del local ───
export function resumenEstadoLocal(stockLocal, vencLocal) {
  const nCriticos  = stockLocal.filter(i => ['critical', 'out'].includes(getLevel(i))).length;
  const nBajos     = stockLocal.filter(i => getLevel(i) === 'low').length;
  const nVencidos  = vencLocal.filter(i => getVencLevel(i.vence) === 'expired').length;
  const nPorVencer = vencLocal.length - nVencidos;
  const nUrgentes  = nCriticos + nVencidos;
  const nAvisos    = nBajos + nPorVencer;

  const base = nUrgentes > 0
    ? { Icono: FiAlertTriangle, bg: 'var(--color-peligro-fondo)', color: 'var(--color-peligro-texto)',
        texto: `${nUrgentes} ${nUrgentes === 1 ? 'requiere' : 'requieren'} acción` }
    : nAvisos > 0
    ? { Icono: FiAlertTriangle, bg: 'var(--color-aviso-fondo)', color: 'var(--color-aviso-texto)',
        texto: `${nAvisos} ${nAvisos === 1 ? 'aviso' : 'avisos'}` }
    : { Icono: FiCheckCircle, bg: 'var(--color-exito-fondo)', color: 'var(--color-exito-texto)', texto: 'Todo en orden' };

  const detalle = [
    nVencidos  > 0 && `${nVencidos} ${nVencidos === 1 ? 'vencido' : 'vencidos'}`,
    nCriticos  > 0 && `${nCriticos} con stock crítico`,
    nBajos     > 0 && `${nBajos} con stock bajo`,
    nPorVencer > 0 && `${nPorVencer} por vencer`,
  ].filter(Boolean).join(' · ') || 'Sin alertas de stock ni de vencimiento';

  return { ...base, detalle };
}

// ─── Métricas: valor en riesgo y ofertas activas ───
export function resumenMetricasLocal(vencLocal, ofertasActivas) {
  const valorDe = (i) => (Number(i.precioVenta) || 0) * (Number(i.qty) || 0);
  const suma = (lista) => lista.reduce((acc, i) => acc + valorDe(i), 0);
  const vencidos  = vencLocal.filter(i => getVencLevel(i.vence) === 'expired');
  const porVencer = vencLocal.filter(i => getVencLevel(i.vence) !== 'expired');
  const valorVencido   = suma(vencidos);
  const valorPorVencer = suma(porVencer);
  return {
    vencidos, porVencer, valorVencido, valorPorVencer,
    valorRiesgo: valorVencido + valorPorVencer,
    nOfertas: ofertasActivas.length,
    valorDe,
  };
}

const ESTILO_FILA = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '8px 0',
  borderBottom: '1px solid var(--c-border, rgba(128,128,128,.25))', fontSize: 13,
};

// Miniatura del producto para las filas de las listas (su foto, o un ícono si no tiene)
const ESTILO_MINIATURA = {
  width: 32, height: 32, borderRadius: 8, overflow: 'hidden', flexShrink: 0,
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: 'var(--c-surface2, var(--color-info-fondo))', color: 'var(--c-textSecondary)',
};
const ESTILO_CON_MINIATURA = { display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 };

function MiniaturaFila({ item, fallback = <FiPackage size={14} /> }) {
  return (
    <span style={ESTILO_MINIATURA}>
      <ImagenConFallback url={item.imagenUrl} alt={item.nombre} fallback={fallback} style={FOTO_CUBRE} />
    </span>
  );
}

function TituloSeccion({ children }) {
  return (
    <p style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 700, letterSpacing: 0.4, color: 'var(--c-textSecondary)' }}>
      {children}
    </p>
  );
}

export function DetalleMetricas({ vencLocal, ofertasActivas }) {
  const m = resumenMetricasLocal(vencLocal, ofertasActivas);
  const enRiesgo = [...vencLocal].sort((a, b) => m.valorDe(b) - m.valorDe(a));

  return (
    <div style={{ color: 'var(--c-textPrimary)' }}>
      <TituloSeccion>VALOR EN RIESGO</TituloSeccion>
      <p style={{ margin: '0 0 2px', fontSize: 22, fontWeight: 700 }}>{formatearPrecio(m.valorRiesgo)}</p>
      <p style={{ margin: '0 0 10px', fontSize: 12, color: 'var(--c-textSecondary)' }}>
        Stock vencido y por vencer, valorizado a precio de venta.
      </p>

      <div style={ESTILO_FILA}>
        <span><span style={{ color: 'var(--color-peligro)' }}>●</span> Vencido (pérdida) · {m.vencidos.length}</span>
        <strong>{formatearPrecio(m.valorVencido)}</strong>
      </div>
      <div style={ESTILO_FILA}>
        <span><span style={{ color: 'var(--color-aviso)' }}>●</span> Por vencer · {m.porVencer.length}</span>
        <strong>{formatearPrecio(m.valorPorVencer)}</strong>
      </div>

      {enRiesgo.length > 0 && (
        <div style={{ marginTop: 12 }}>
          {enRiesgo.map(i => {
            const vencido = getVencLevel(i.vence) === 'expired';
            return (
              <div key={i.id} style={ESTILO_FILA}>
                <span style={ESTILO_CON_MINIATURA}>
                  <MiniaturaFila item={i} />
                  <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontWeight: 600 }}>
                    {i.nombre}{i.inactivo && <EtiquetaDesactivado />}
                  </span>
                  <span style={{ fontSize: 11.5, color: vencido ? 'var(--color-peligro)' : 'var(--color-aviso)' }}>
                    {i.qty} {i.unitQty} ·{' '}
                    {vencido
                      ? `venció hace ${Math.abs(i.vence)} ${Math.abs(i.vence) === 1 ? 'día' : 'días'}`
                      : i.vence === 0 ? 'vence hoy' : `vence en ${i.vence} ${i.vence === 1 ? 'día' : 'días'}`}
                  </span>
                  </span>
                </span>
                <strong>{formatearPrecio(m.valorDe(i))}</strong>
              </div>
            );
          })}
        </div>
      )}

      <div style={{ marginTop: 22 }}>
        <TituloSeccion>OFERTAS ACTIVAS · {ofertasActivas.length}</TituloSeccion>
        {ofertasActivas.length === 0 ? (
          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--c-placeholder, #B0ADA8)' }}>
            No hay productos con la oferta activa en este local.
          </p>
        ) : ofertasActivas.map(o => {
          const descuento = o.precioVenta > 0 ? Math.round((1 - o.oferta / o.precioVenta) * 100) : 0;
          return (
            <div key={o.id} style={ESTILO_FILA}>
              <span style={ESTILO_CON_MINIATURA}>
                <MiniaturaFila item={o} />
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontWeight: 600 }}>
                    {o.nombre}{o.inactivo && <EtiquetaDesactivado />}
                  </span>
                  <span style={{ fontSize: 11.5, color: 'var(--c-textSecondary)' }}>
                    Stock: {o.qty} {o.unitQty}
                  </span>
                </span>
              </span>
              <span style={{ textAlign: 'right' }}>
                <strong style={{ color: 'var(--color-exito)' }}>{formatearPrecio(o.oferta)}</strong>
                <span style={{ display: 'block', fontSize: 11.5, color: 'var(--c-textSecondary)' }}>
                  antes {formatearPrecio(o.precioVenta)}{descuento > 0 ? ` · -${descuento}%` : ''}
                </span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Recetas: preparables, incompletas e ingredientes más usados ───
export const textoUnidades = (n) => `${n} ${n === 1 ? 'unidad' : 'unidades'}`;

export function colorPreparables(n) {
  if (n <= 0) return 'var(--color-peligro)';
  if (n <= 3) return 'var(--color-aviso)';
  return 'var(--color-exito)';
}

// Ingredientes sin producto activo (desasignados o con producto desactivado)
export function textoFaltantes(r) {
  const nombres = (r.faltantes ?? []).map(f => f.nombreIngrediente).join(', ');
  return nombres ? `Sin producto activo: ${nombres}` : 'Producto elaborado incompleto';
}

export function textoLimitante(r) {
  if (r.incompleta) return textoFaltantes(r);
  const lim = r.limitante;
  if (!lim) return 'Sin ingredientes';
  if (lim.sinAsignar) return `${lim.nombreIngrediente}: sin producto asignado`;
  return `Limita: ${lim.nombreIngrediente}${lim.nombreProducto ? ` (${lim.nombreProducto})` : ''}`;
}

const ESTILO_TILE = {
  flex: 1, minWidth: 0, padding: '10px 12px', borderRadius: 10,
  background: 'var(--c-surface2, rgba(128,128,128,.10))',
};

function TileResumen({ label, value, color }) {
  return (
    <div style={ESTILO_TILE}>
      <span style={{ display: 'block', fontSize: 11, color: 'var(--c-textSecondary)' }}>{label}</span>
      <span style={{ display: 'block', fontSize: 20, fontWeight: 700, color: color ?? 'var(--c-textPrimary)' }}>{value}</span>
    </div>
  );
}

function FilaReceta({ r, sub, subColor, derecha }) {
  return (
    <div style={{ ...ESTILO_FILA, alignItems: 'flex-start' }}>
      <span style={{ ...ESTILO_CON_MINIATURA, alignItems: 'flex-start' }}>
        <MiniaturaFila item={r} fallback="🍽️" />
        <span style={{ minWidth: 0 }}>
          <span style={{ display: 'block', fontWeight: 600 }}>{r.nombre}</span>
          <span style={{ display: 'block', fontSize: 11.5, marginTop: 1, color: subColor ?? 'var(--c-textSecondary)' }}>{sub}</span>
        </span>
      </span>
      {derecha}
    </div>
  );
}

export function DetalleRecetas({ resumen, localLabel }) {
  const { total, inactivas, sinAsignar, recetas, ingredienteClave, ranking } = resumen;

  const activasLista = recetas.filter(r => r.activa);
  const incompletas  = activasLista.filter(r => r.incompleta);
  const sinStock     = activasLista.filter(r => !r.incompleta && r.preparables <= 0);
  const disponibles  = activasLista.filter(r => !r.incompleta && r.preparables > 0);
  const desactivadas = recetas.filter(r => !r.activa);

  if (total === 0) {
    return (
      <p style={{ margin: 0, fontSize: 12.5, color: 'var(--c-placeholder, #B0ADA8)' }}>
        {localLabel} todavía no tiene productos elaborados asignados.
      </p>
    );
  }

  const unidades = (r) => (
    <span style={{ textAlign: 'right', whiteSpace: 'nowrap', color: colorPreparables(r.preparables) }}>
      <strong style={{ fontSize: 16 }}>{r.preparables}</strong>
      <span style={{ display: 'block', fontSize: 10.5, color: 'var(--c-textSecondary)' }}>
        {r.preparables === 1 ? 'unidad' : 'unidades'}
      </span>
    </span>
  );

  return (
    <div style={{ color: 'var(--c-textPrimary)' }}>
      {/* ─── Resumen ─── */}
      <div style={{ display: 'flex', gap: 8 }}>
        <TileResumen label="Productos elaborados" value={total} />
        <TileResumen label="Se pueden preparar" value={`${disponibles.length}/${activasLista.length}`}
          color={disponibles.length < activasLista.length ? 'var(--color-peligro)' : 'var(--color-exito)'} />
        <TileResumen label="Incompletas" value={incompletas.length} color={incompletas.length > 0 ? 'var(--color-aviso)' : undefined} />
      </div>
      {(inactivas > 0 || sinAsignar > 0) && (
        <p style={{ margin: '8px 0 0', fontSize: 11.5, color: 'var(--c-textSecondary)' }}>
          {[
            inactivas > 0 && `${inactivas} ${inactivas === 1 ? 'desactivada' : 'desactivadas'}`,
            sinAsignar > 0 && `${sinAsignar} del recetario sin asignar a este local`,
          ].filter(Boolean).join(' · ')}
        </p>
      )}

      {/* ─── Ingredientes más usados ─── */}
      {ingredienteClave && (
        <div style={{ marginTop: 22 }}>
          <TituloSeccion>INGREDIENTES MÁS USADOS</TituloSeccion>
          <p style={{ margin: '0 0 8px', fontSize: 12, color: 'var(--c-textSecondary)' }}>
            <strong style={{ color: 'var(--c-textPrimary)' }}>{ingredienteClave.nombre}</strong> está en {ingredienteClave.recetas} de {ingredienteClave.de} productos elaborados.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {ranking.map((ing, i) => (
              <span
                key={ing.nombre}
                style={{
                  padding: '3px 9px', borderRadius: 999, fontSize: 11.5, fontWeight: i === 0 ? 600 : 400,
                  background: 'var(--c-surface2, rgba(128,128,128,.10))',
                  border: '1px solid var(--c-border, rgba(128,128,128,.25))',
                }}
              >
                {ing.nombre} · {ing.recetas}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* ─── Grupos de recetas ─── */}
      {incompletas.length > 0 && (
        <Subseccion titulo="Incompletas" cantidad={incompletas.length} color="var(--color-aviso)" claseLista="">
          {incompletas.map(r => <FilaReceta key={r.id} r={r} sub={textoFaltantes(r)} subColor="var(--color-aviso)" />)}
        </Subseccion>
      )}
      {sinStock.length > 0 && (
        <Subseccion titulo="Sin stock suficiente" cantidad={sinStock.length} color="var(--color-peligro)" claseLista="">
          {sinStock.map(r => <FilaReceta key={r.id} r={r} sub={textoLimitante(r)} derecha={unidades(r)} />)}
        </Subseccion>
      )}
      {disponibles.length > 0 && (
        <Subseccion titulo="Se pueden preparar" cantidad={disponibles.length} color="var(--color-exito)" claseLista="">
          {disponibles.map(r => <FilaReceta key={r.id} r={r} sub={textoLimitante(r)} derecha={unidades(r)} />)}
        </Subseccion>
      )}
      {desactivadas.length > 0 && (
        <Subseccion titulo="Desactivadas" cantidad={desactivadas.length} color="#9A9A9A" claseLista="">
          <div style={{ opacity: 0.6 }}>
            {desactivadas.map(r => (
              <FilaReceta key={r.id} r={r} sub={r.incompleta ? textoFaltantes(r) : 'No se ofrece en caja'} />
            ))}
          </div>
        </Subseccion>
      )}
    </div>
  );
}