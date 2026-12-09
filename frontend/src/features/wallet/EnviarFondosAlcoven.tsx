import SelectLegible from '../../components/SelectLegible';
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
  const [monto, setMonto] = useState(intento ? String(intento.monto) : '');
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
    const limpio = monto.trim().replace(',', '.');
    const valor = Number(limpio);
    if (!intento && (!origen || !destino || !/^\d+(?:\.\d{1,2})?$/.test(limpio) || valor <= 0 || valor > 1_000_000_000_000)) {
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
    <Modal onClose={onCerrar} bloqueado={ocupado} ariaLabel="Enviar fondos a ALCOVEN" ancho="max-w-md">
      <form onSubmit={enviar} className="space-y-4 p-5">
        <h2 className="text-lg font-bold text-text-primary">Enviar fondos a ALCOVEN</h2>
        <p className="text-sm text-text-secondary">Registra la salida en Pronoia y la entrada en ALCOVEN. Ambas cuentas deben usar la misma moneda.</p>
        {cajas.length === 0 && !intento && <p role="status" className="text-sm text-text-secondary">ALCOVEN necesita una cuenta activa para recibir fondos.</p>}
        <label className="block text-sm font-medium">Cuenta de origen en Pronoia
          <SelectLegible className={INPUT} value={origen} disabled={!!intento} required onChange={e => { setOrigen(e.target.value); setDestino(''); }}>
            <option value="">Selecciona la cuenta de origen</option>
            {cuentas.map(c => <option key={c.id} value={c.id}>{c.nombre} · {c.moneda}</option>)}
          </SelectLegible>
        </label>
        <label className="block text-sm font-medium">Cuenta de destino en ALCOVEN
          <SelectLegible className={INPUT} value={destino} disabled={!origen || !!intento} required onChange={e => setDestino(e.target.value)}>
            <option value="">Selecciona la cuenta de destino</option>
            {elegibles.map(c => <option key={c.id} value={c.id}>{c.nombre} · {c.moneda}</option>)}
          </SelectLegible>
        </label>
        {cajaOrigen && elegibles.length === 0 && !intento && <p role="status" className="text-sm text-text-secondary">ALCOVEN todavía no tiene una cuenta en {cajaOrigen.moneda}.</p>}
        <label className="block text-sm font-medium">Monto {cajaOrigen?.moneda}
          <input className={INPUT} type="text" inputMode="decimal" required value={monto} disabled={!!intento} onChange={e => setMonto(e.target.value)} />
        </label>
        <label className="block text-sm font-medium">Descripci?n
          <input className={INPUT} value={descripcion} maxLength={500} disabled={!!intento || ocupado} onChange={e => setDescripcion(e.target.value)} />
        </label>
        <label className="block text-sm font-medium">Comprobante de pago
          <input className={INPUT} type="file" accept="image/*" multiple disabled={!!intento || ocupado} onChange={e => {
            const { validos, errores } = filtrarComprobantes(Array.from(e.target.files ?? []), 0);
            setArchivos(errores.length ? [] : validos);
            setError(errores[0] ?? null);
            e.target.setCustomValidity(errores[0] ?? '');
          }} />
        </label>
        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <BotonAccion variante="secundario" disabled={ocupado} onClick={onCerrar}>Cerrar</BotonAccion>
          <button type="submit" disabled={ocupado || (!intento && (!origen || !destino))}
            className="rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">
            {ocupado ? 'Registrando…' : intento ? 'Reintentar envío' : 'Registrar envío'}
          </button>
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
