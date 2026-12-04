import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FiX, FiZap } from 'react-icons/fi';

// ─── Estilos ───
const CSS = `
.ec-root { position: fixed; inset: 0; z-index: 5000; display: flex; flex-direction: column; background: #000; color: #fff; }
.ec-header { position: absolute; top: 0; left: 0; right: 0; z-index: 2; display: flex; align-items: center; justify-content: space-between;
  gap: 12px; padding: calc(env(safe-area-inset-top, 0px) + 12px) 16px 12px; background: linear-gradient(to bottom, rgba(0,0,0,.7), transparent); }
.ec-title { margin: 0; font-size: 16px; font-weight: 700; }
.ec-iconbtn { display: flex; align-items: center; justify-content: center; width: 40px; height: 40px; padding: 0; border: none;
  border-radius: 50%; cursor: pointer; background: rgba(255,255,255,.18); color: #fff; }
.ec-iconbtn-on { background: #F2C94C; color: #000; }
.ec-video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.ec-visor { position: absolute; inset: 0; z-index: 1; display: flex; align-items: center; justify-content: center; pointer-events: none; }
.ec-marco { position: relative; width: min(82vw, 380px); height: min(40vw, 190px); border-radius: 14px;
  box-shadow: 0 0 0 100vmax rgba(0,0,0,.55); border: 2px solid rgba(255,255,255,.9); }
.ec-linea { position: absolute; left: 8px; right: 8px; top: 50%; height: 2px; background: #FF4D4F; box-shadow: 0 0 8px #FF4D4F;
  animation: ec-barrido 1.6s ease-in-out infinite alternate; }
@keyframes ec-barrido { from { top: 12%; } to { top: 88%; } }
.ec-footer { position: absolute; left: 0; right: 0; bottom: 0; z-index: 2; padding: 16px 20px calc(env(safe-area-inset-bottom, 0px) + 20px);
  text-align: center; background: linear-gradient(to top, rgba(0,0,0,.75), transparent); }
.ec-hint { margin: 0 0 12px; font-size: 13.5px; }
.ec-btn { padding: 12px 20px; font-size: 14px; font-weight: 600; border-radius: 12px; cursor: pointer; border: none; background: #fff; color: #000; }
.ec-error { position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 16px; padding: 32px; text-align: center; background: #111; }
.ec-error p { margin: 0; font-size: 15px; line-height: 1.5; max-width: 320px; }
@media (prefers-reduced-motion: reduce) { .ec-linea { animation: none; } }
`;

// ─── Constantes ───
const FORMATOS_NATIVOS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'];
const INTERVALO_MS = 150;          // frecuencia de lectura (detector nativo)
const LECTURAS_CONSECUTIVAS = 2;   // mismo código N veces seguidas => evita falsas lecturas
const LARGO_MINIMO = 6;            // igual que `minLength` del BarcodeScanner de pistola

function mensajeDeError(err) {
  if (!window.isSecureContext) return 'La cámara solo funciona en conexiones seguras (HTTPS).';
  switch (err?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Permiso de cámara denegado. Habilítalo en los ajustes del navegador y vuelve a intentarlo.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No se encontró una cámara disponible en este dispositivo.';
    case 'NotReadableError':
      return 'La cámara está siendo usada por otra aplicación. Ciérrala e intenta nuevamente.';
    default:
      return 'No se pudo iniciar la cámara. Ingresa el código manualmente.';
  }
}

/**
 * Escáner de códigos de barras con la cámara del dispositivo.
 * - Usa BarcodeDetector nativo (Chrome/Android) y, si no existe (iOS/Safari, Firefox),
 *   carga @zxing/browser bajo demanda.
 * - Props: abierto, onDetectado(codigo), onCerrar().
 */
export default function EscanerCamara({ abierto, onDetectado, onCerrar }) {
  const videoRef = useRef(null);
  const onDetectadoRef = useRef(onDetectado);
  const [error, setError] = useState('');
  const [linterna, setLinterna] = useState({ disponible: false, activa: false });

  useEffect(() => { onDetectadoRef.current = onDetectado; }, [onDetectado]);

  useEffect(() => {
    if (!abierto) return undefined;

    let cancelado = false;
    let stream = null;
    let temporizador = null;
    let controlesZxing = null;
    let ultimo = '';
    let repeticiones = 0;
    let entregado = false;

    setError('');
    setLinterna({ disponible: false, activa: false });

    // Valida y entrega el código cuando se lee de forma estable
    function procesar(texto) {
      if (entregado || cancelado) return;
      const codigo = String(texto ?? '').trim();
      if (codigo.length < LARGO_MINIMO) return;
      repeticiones = codigo === ultimo ? repeticiones + 1 : 1;
      ultimo = codigo;
      if (repeticiones < LECTURAS_CONSECUTIVAS) return;
      entregado = true;
      navigator.vibrate?.(60);
      onDetectadoRef.current?.(codigo);
    }

    function detectarLinterna() {
      const pista = videoRef.current?.srcObject?.getVideoTracks?.()[0];
      const caps = pista?.getCapabilities?.();
      if (caps?.torch) setLinterna({ disponible: true, activa: false });
    }

    async function iniciarNativo() {
      const detector = new window.BarcodeDetector({ formats: FORMATOS_NATIVOS });
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      if (cancelado) { stream.getTracks().forEach((t) => t.stop()); return; }
      const video = videoRef.current;
      video.srcObject = stream;
      await video.play().catch(() => {});
      detectarLinterna();

      let leyendo = false;
      temporizador = setInterval(async () => {
        if (leyendo || video.readyState < 2) return;
        leyendo = true;
        try {
          const resultados = await detector.detect(video);
          if (resultados.length) procesar(resultados[0].rawValue);
        } catch { /* frame no legible: se ignora */ }
        leyendo = false;
      }, INTERVALO_MS);
    }

    async function iniciarZxing() {
      const [{ BrowserMultiFormatReader }, { DecodeHintType, BarcodeFormat }] = await Promise.all([
        import('@zxing/browser'),
        import('@zxing/library'),
      ]);
      if (cancelado) return;
      const hints = new Map();
      hints.set(DecodeHintType.POSSIBLE_FORMATS, [
        BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E,
        BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.ITF,
      ]);
      hints.set(DecodeHintType.TRY_HARDER, true);
      const lector = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: INTERVALO_MS });
      const controles = await lector.decodeFromConstraints(
        { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
        videoRef.current,
        (resultado) => { if (resultado) procesar(resultado.getText()); },
      );
      if (cancelado) { controles.stop(); return; }
      controlesZxing = controles;
      detectarLinterna();
    }

    async function iniciar() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('sin getUserMedia'), { name: 'NotFoundError' });
        if ('BarcodeDetector' in window) await iniciarNativo();
        else await iniciarZxing();
      } catch (err) {
        if (!cancelado) setError(mensajeDeError(err));
      }
    }
    iniciar();

    return () => {
      cancelado = true;
      if (temporizador) clearInterval(temporizador);
      try { controlesZxing?.stop(); } catch { /* ya detenido */ }
      stream?.getTracks().forEach((t) => t.stop());
      const video = videoRef.current;
      if (video?.srcObject) {
        video.srcObject.getTracks?.().forEach((t) => t.stop());
        video.srcObject = null;
      }
    };
  }, [abierto]);

  async function alternarLinterna() {
    const pista = videoRef.current?.srcObject?.getVideoTracks?.()[0];
    if (!pista) return;
    const activa = !linterna.activa;
    try {
      await pista.applyConstraints({ advanced: [{ torch: activa }] });
      setLinterna((prev) => ({ ...prev, activa }));
    } catch { /* el dispositivo no permitió la linterna */ }
  }

  if (!abierto) return null;

  // Portal + stopPropagation: el overlay padre (modal) cierra al hacer clic, y los eventos
  // de un portal burbujean por el árbol de React.
  return createPortal(
    <div className="ec-root" role="dialog" aria-modal="true" aria-label="Escanear código de barras" onClick={(e) => e.stopPropagation()}>
      <style>{CSS}</style>

      <video ref={videoRef} className="ec-video" playsInline muted autoPlay />

      <div className="ec-header">
        <p className="ec-title">Escanear código de barras</p>
        <div style={{ display: 'flex', gap: 8 }}>
          {linterna.disponible && (
            <button
              type="button"
              className={`ec-iconbtn ${linterna.activa ? 'ec-iconbtn-on' : ''}`}
              onClick={alternarLinterna}
              aria-label={linterna.activa ? 'Apagar linterna' : 'Encender linterna'}
              aria-pressed={linterna.activa}
            >
              <FiZap size={18} />
            </button>
          )}
          <button type="button" className="ec-iconbtn" onClick={onCerrar} aria-label="Cerrar cámara">
            <FiX size={20} />
          </button>
        </div>
      </div>

      {!error && (
        <>
          <div className="ec-visor" aria-hidden="true">
            <div className="ec-marco"><div className="ec-linea" /></div>
          </div>
          <div className="ec-footer">
            <p className="ec-hint">Centra el código de barras dentro del recuadro</p>
            <button type="button" className="ec-btn" onClick={onCerrar}>Ingresar manualmente</button>
          </div>
        </>
      )}

      {error && (
        <div className="ec-error" role="alert">
          <p>{error}</p>
          <button type="button" className="ec-btn" onClick={onCerrar}>Ingresar manualmente</button>
        </div>
      )}
    </div>,
    document.body,
  );
}