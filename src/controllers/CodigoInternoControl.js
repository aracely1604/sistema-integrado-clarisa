import { doc, runTransaction } from 'firebase/firestore';
import { db } from '../firebase';
import { obtenerProductoPorCodigoBarra } from './ProductoControl';

// ─── Constantes ───
const PREFIJO = '29';
const LARGO_SECUENCIA = 10;
const MAX_INTENTOS = 20;

const contadorRef = () => doc(db, 'configuracion', 'codigosInternos');
const contadorGranelRef = () => doc(db, 'configuracion', 'codigosGranel');

// ─── Dígito verificador ───
function digitoVerificadorEan13(doce) {
  let suma = 0;
  for (let i = 0; i < 12; i += 1) suma += Number(doce[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (suma % 10)) % 10;
}

// ─── Validación ───
export function esCodigoInterno(codigo) {
  return /^29\d{10,11}$/.test(String(codigo ?? '').trim());
}

// ─── Códigos internos EAN-13 ───
async function siguienteNumero() {
  return runTransaction(db, async (tx) => {
    const ref = contadorRef();
    const snap = await tx.get(ref);
    const siguiente = (snap.exists() ? Number(snap.data()?.ultimo) || 0 : 0) + 1;
    tx.set(ref, { ultimo: siguiente, actualizadoEn: new Date().toISOString() });
    return siguiente;
  });
}

export async function generarCodigoInterno() {
  for (let intento = 0; intento < MAX_INTENTOS; intento += 1) {
    const numero = await siguienteNumero();
    const doce = PREFIJO + String(numero).padStart(LARGO_SECUENCIA, '0');
    const codigo = doce + digitoVerificadorEan13(doce);
    if (!(await obtenerProductoPorCodigoBarra(codigo))) return codigo;
  }
  throw new Error('No se pudo generar un código disponible. Intenta nuevamente.');
}
// ─── Productos a granel: Code 128 "GR-0000" ───
async function siguienteNumeroGranel() {
  return runTransaction(db, async (tx) => {
    const ref = contadorGranelRef();
    const snap = await tx.get(ref);
    const siguiente = (snap.exists() ? Number(snap.data()?.ultimo) || 0 : 0) + 1;
    tx.set(ref, { ultimo: siguiente, actualizadoEn: new Date().toISOString() });
    return siguiente;
  });
}

export async function generarCodigoGranel() {
  for (let intento = 0; intento < MAX_INTENTOS; intento += 1) {
    const numero = await siguienteNumeroGranel();
    const codigo = `GR-${String(numero).padStart(4, '0')}`;
    if (!(await obtenerProductoPorCodigoBarra(codigo))) return codigo;
  }
  throw new Error('No se pudo generar un código disponible. Intenta nuevamente.');
}
