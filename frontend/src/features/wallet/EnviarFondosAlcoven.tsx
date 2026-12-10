import SelectorBanca from '../cochinito/SelectorBanca';
import CalculadoraMonto from '../cochinito/formulario/CalculadoraMonto';
import EncabezadoMovimiento from '../cochinito/formulario/EncabezadoMovimiento';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import type { Banca } from '@shared/types/index.js';
import Modal from '../../components/Modal';
import { BotonAccion } from '../../components/ui';
import { useAuth } from '../../hooks/use-auth-context';
import { useToast } from '../../hooks/use-toast-context';
import { storageSeguro } from '../../lib/borrador';
import { esGalpon } from '../../lib/operacion-galpon';
import { apiFetch, ApiError } from '../../services/api-client';

import { subirComprobantePago } from '../../services/storage-service';
import { comprimirImagen } from '../../lib/image-compress';
import { filtrarComprobantes } from '../../lib/comprobante-imagen';

const RUTA = '/api/galpones-compartidos/envio-alcoven';
const INPUT = 'w-full rounded-lg border border-border bg-surface px-3 py-2 text-text-primary';
type Caja = Pick<Banca, 'id' | 'nombre' | 'moneda'>;
type Intento = { intento: string; origen: string; destino: string; monto: number; descripcion?: string; comprobantes?: string[] };

function EnviosAlcovenDisponibles({ cuentas, usuarioId, onEnviado }: { cuentas: Banca[]; usuarioId: string; onEnviado: () => void }) {
  const cuentasOrigen = cuentas.filter(c => !c.archivada && c.puedeEditar !== false);
  const clave = `wallet.envio-alcoven.${usuarioId}`;
  const [cajas, setCajas] = useState<Caja[] | null>(null);
  const [abierto, setAbierto] = useState(false);

  useEffect(() => {
    let vigente = true;
    apiFetch<{ cajas: Caja[] }>(RUTA).then(r => { if (vigente) setCajas(r.cajas); }, () => undefined);
    return () => { vigente = false; };
  }, []);

  if (!cajas || cuentasOrigen.length === 0) return null;
  return (
    <>
      <BotonAccion soloEnLinea variante="secundario" icono={<ArrowRight size={16} />} onClick={() => setAbierto(true)}>Enviar a ALCOVEN</BotonAccion>
      {abierto && <FormularioEnvio cuentas={cuentasOrigen} cajas={cajas} clave={clave} onCerrar={() => setAbierto(false)}
        onEnviado={() => { setAbierto(false); onEnviado(); }} />}
    </>
  );
}

function leerIntento(clave: string): Intento | null {
  try {
    const dato = storageSeguro(true)?.getItem(clave);
    return dato ? JSON.parse(dato) as Intento : null;
  } catch { return null; }
}

function FormularioEnvio({ cuentas, cajas, clave, onCerrar, onEnviado }: {
  cuentas: Banca[]; cajas: Caja[]; clave: string; onCerrar: () => void; onEnviado: () => void;
}) {
  const [intento, setIntento] = useState(() => leerIntento(clave));
  const [origen, setOrigen] = useState(intento?.origen ?? '');
  const [destino, setDestino] = useState(intento?.destino ?? '');
  const [montoTexto, setMontoTexto] = useState(intento ? String(intento.monto) : '');
  const [monto, setMonto] = useState<number | null>(intento?.monto ?? null);
  const [detalles, setDetalles] = useState(false);
  const [descripcion, setDescripcion] = useState(intento?.descripcion ?? '');
  const [archivos, setArchivos] = useState<File[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activo = useRef(false);
  const toast = useToast();
  const cajaOrigen = cuentas.find(c => c.id === origen);
  const elegibles = cajas.filter(c => !origen || c.moneda === cajaOrigen?.moneda);

  const enviar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (activo.current) return;
    const valor = monto ?? 0;
    if (!intento && (!origen || !destino || !/^\d+(?:\.\d{1,2})?$/.test(String(valor)) || valor <= 0 || valor > 1_000_000_000_000)) {
      setError('Elige ambas cuentas e indica un monto positivo con hasta dos decimales.');
      return;
    }
    const storage = storageSeguro(true);
    activo.current = true;
    setOcupado(true);
    setError(null);
    try {
      const pendiente = intento ?? { intento: crypto.randomUUID(), origen, destino, monto: valor, descripcion: descripcion.trim(), comprobantes: await subirAdjuntos(archivos) };
      setIntento(pendiente);
      storage?.setItem(clave, JSON.stringify(pendiente));
      await apiFetch(RUTA, { method: 'POST', body: pendiente });
    } catch (e) {
      if (e instanceof ApiError && [400, 403, 409, 422].includes(e.status)) {
        storage?.removeItem(clave);
        setIntento(null);
      }
      setError(e instanceof Error ? e.message : 'No se pudo confirmar el envío. Reintenta para usar la misma referencia.');
      activo.current = false;
      setOcupado(false);
      return;
    }
    storage?.removeItem(clave);
    toast.exito('Envío a ALCOVEN registrado en ambas Wallets.');
    onEnviado();
  };

  return (
    <Modal onClose={() => detalles ? setDetalles(false) : onCerrar()} bloqueado={ocupado} ariaLabel="Transferencia a ALCOVEN"
      overlayClassName="bg-black/50 flex items-stretch justify-center sm:items-center sm:p-4 z-50"
      panelClassName="bg-surface w-full h-[100dvh] sm:h-[min(92dvh,760px)] sm:max-w-md sm:rounded-2xl shadow-xl flex flex-col overflow-hidden">
      <form onSubmit={enviar} className="flex min-h-0 flex-1 flex-col">
        <EncabezadoMovimiento tipo="transferencia" onTipo={() => undefined} colorHex="#08658c"
          vista={detalles ? 'detalles' : 'calculadora'} titulo={detalles ? 'Descripci?n y comprobantes' : 'Transferencia a ALCOVEN'}
          guardando={ocupado} congelado onCerrar={onCerrar} onVolver={() => setDetalles(false)} />
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {error && <p role="alert" className="mb-3 text-sm text-red-600">{error}</p>}
          <fieldset disabled={!!intento || ocupado} className="min-w-0 space-y-3">
            <div hidden={detalles} className="space-y-3">
              <div>
                <span className="mb-1 block text-xs font-medium">De la cuenta</span>
                <SelectorBanca bancas={cuentas} valor={origen} ariaLabel="De la cuenta" conSaldo={false}
                  onChange={id => { setOrigen(id); setDestino(''); }} />
              </div>
              <div>
                <span className="mb-1 block text-xs font-medium">A la cuenta de ALCOVEN</span>
                <SelectorBanca bancas={origen ? elegibles : []} valor={destino} ariaLabel="A la cuenta"
                  conSaldo={false} placeholder="Selecciona la cuenta de destino"
                  mensajeVacio={origen ? 'ALCOVEN no tiene cuentas activas en esta moneda.' : 'Selecciona primero la cuenta de origen.'} onChange={setDestino} />
              </div>
              <button type="button" className="w-full rounded-lg border border-w-borde bg-w-grupo px-3 py-2.5 text-left text-sm"
                onClick={() => setDetalles(true)}>Descripci?n y comprobantes</button>
              <CalculadoraMonto valor={montoTexto} onCambio={(valor, numero) => { setMontoTexto(valor); setMonto(numero); }}
                moneda={cajaOrigen?.moneda === 'VES' ? 'Bs' : cajaOrigen?.moneda ?? 'USD'} colorAcento="#08658c" />
            </div>
            <div hidden={!detalles} className="space-y-3">
              <label className="block text-sm font-medium">Descripci?n
                <input className={INPUT} value={descripcion} maxLength={500} onChange={e => setDescripcion(e.target.value)} />
              </label>
              <label className="block text-sm font-medium">Comprobante de pago
                <input className={INPUT} type="file" accept="image/*" multiple onChange={e => {
                  const { validos, errores } = filtrarComprobantes(Array.from(e.target.files ?? []), 0);
                  setArchivos(errores.length ? [] : validos);
                  setError(errores[0] ?? null);
                  e.target.setCustomValidity(errores[0] ?? '');
                }} />
              </label>
            </div>
          </fieldset>
        </div>
      </form>
    </Modal>
  );
}

async function subirAdjuntos(archivos: File[]): Promise<string[]> {
  const urls: string[] = [];
  for (const archivo of archivos) {
    const url = await subirComprobantePago(await comprimirImagen(archivo));
    if (!url) throw new Error('No se pudo subir el comprobante.');
    urls.push(url);
  }
  return urls;
}

export default function EnviarFondosAlcoven({ cuentas, onEnviado }: { cuentas: Banca[]; onEnviado: () => void }) {
  const { usuario } = useAuth();
  if (esGalpon || !usuario) return null;
  return <EnviosAlcovenDisponibles key={usuario.id} cuentas={cuentas} usuarioId={usuario.id} onEnviado={onEnviado} />;
}
