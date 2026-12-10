import { useState, type FormEvent } from 'react';
import { TIPOS_ACTIVO_SUGERIDOS, type Inversion } from '@shared/types/panorama.js';
import { hoyNegocio } from '../../../lib/fecha-negocio';
import { useSoloEnLinea } from '../../../lib/offline/solo-en-linea';
import { actualizarInversion, crearInversion } from '../../../services/panorama-service';
import { formatearNumero } from '../../../lib/formato';
import { validarFormularioInversion, type EntradaFormularioInversion } from './panorama-inversiones';

const CAMPO = 'w-full rounded-lg border border-w-borde bg-w-tarjeta px-3 py-2 text-sm text-w-texto focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento';
const ETIQUETA = 'mb-1 block text-xs font-medium text-w-texto2';

interface Props {
  /** null = nueva inversión; con valor = actualizar la existente. */
  inversion: Inversion | null;
  onGuardada: () => void;
  onCancelar: () => void;
}

function entradaInicial(i: Inversion | null): EntradaFormularioInversion {
  return {
    nombre: i?.nombre ?? '',
    tipoActivo: i?.tipoActivo ?? '',
    valorTexto: i ? formatearNumero(i.valorUsd, 2) : '',
    // En una actualización la fecha arranca en hoy: es la fecha en que se está valorando de nuevo.
    fechaValoracion: hoyNegocio(),
    nota: i?.nota ?? '',
  };
}

function mensajeDe(e: unknown): string {
  return e instanceof Error && e.message ? e.message : 'No se pudo guardar. Intenta de nuevo.';
}

/** Registrar o actualizar el valor MANUAL de una inversión. Valida antes de enviar (el servidor valida de nuevo). */
export default function FormularioInversion({ inversion, onGuardada, onCancelar }: Props) {
  const [entrada, setEntrada] = useState(() => entradaInicial(inversion));
  const [errores, setErrores] = useState<ReturnType<typeof validarFormularioInversion>['errores']>({});
  const [errorServidor, setErrorServidor] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const enLinea = useSoloEnLinea();
  const campo = (k: keyof EntradaFormularioInversion) => (e: { target: { value: string } }) => setEntrada(prev => ({ ...prev, [k]: e.target.value }));

  async function enviar(ev: FormEvent) {
    ev.preventDefault();
    if (guardando) return;
    const r = validarFormularioInversion(entrada, hoyNegocio());
    setErrores(r.errores);
    if (!r.valor) return;
    setGuardando(true);
    setErrorServidor(null);
    try {
      if (inversion) await actualizarInversion(inversion.id, r.valor);
      else await crearInversion(r.valor);
      onGuardada();
    } catch (e) {
      setErrorServidor(mensajeDe(e));
      setGuardando(false);
    }
  }

  const error = (k: keyof EntradaFormularioInversion) => errores[k] && <p role="alert" className="mt-1 text-xs text-w-negativo">{errores[k]}</p>;
  return (
    <form onSubmit={enviar} noValidate aria-label={inversion ? 'Actualizar inversión' : 'Nueva inversión'} className="space-y-3 rounded-2xl border border-w-borde bg-w-tarjeta p-4">
      <p className="text-xs text-w-texto2">Valor manual en USD: lo escribe una persona, no es el precio de mercado. Se guarda con su fecha de valoración.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="inv-nombre" className={ETIQUETA}>Nombre</label>
          <input id="inv-nombre" className={CAMPO} value={entrada.nombre} onChange={campo('nombre')} maxLength={120} aria-invalid={Boolean(errores.nombre)} />
          {error('nombre')}
        </div>
        <div>
          <label htmlFor="inv-tipo" className={ETIQUETA}>Tipo de activo</label>
          <input id="inv-tipo" className={CAMPO} list="inv-tipos" value={entrada.tipoActivo} onChange={campo('tipoActivo')} maxLength={20} aria-invalid={Boolean(errores.tipoActivo)} />
          <datalist id="inv-tipos">{TIPOS_ACTIVO_SUGERIDOS.map(t => <option key={t} value={t} />)}</datalist>
          {error('tipoActivo')}
        </div>
        <div>
          <label htmlFor="inv-valor" className={ETIQUETA}>Valor actual en USD</label>
          <input id="inv-valor" className={CAMPO} inputMode="decimal" value={entrada.valorTexto} onChange={campo('valorTexto')} placeholder="1.250,00" aria-invalid={Boolean(errores.valorTexto)} />
          {error('valorTexto')}
        </div>
        <div>
          <label htmlFor="inv-fecha" className={ETIQUETA}>Fecha de valoración</label>
          <input id="inv-fecha" type="date" className={CAMPO} value={entrada.fechaValoracion} max={hoyNegocio()} onChange={campo('fechaValoracion')} aria-invalid={Boolean(errores.fechaValoracion)} />
          {error('fechaValoracion')}
        </div>
      </div>
      <div>
        <label htmlFor="inv-nota" className={ETIQUETA}>Nota (opcional)</label>
        <textarea id="inv-nota" className={CAMPO} rows={2} value={entrada.nota} onChange={campo('nota')} maxLength={500} />
        {error('nota')}
      </div>
      {errorServidor && <p role="alert" className="text-sm text-w-negativo">{errorServidor}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onCancelar} className="rounded-lg border border-w-borde px-4 py-2 text-sm font-medium text-w-texto hover:bg-w-grupo focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento">Cancelar</button>
        <button
          type="submit"
          {...enLinea.props(guardando)}
          className="rounded-lg bg-w-acento px-4 py-2 text-sm font-medium text-w-sobre-acento focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento disabled:cursor-not-allowed disabled:opacity-50"
        >
          {guardando ? 'Guardando…' : inversion ? 'Guardar valor' : 'Registrar inversión'}
        </button>
      </div>
    </form>
  );
}
