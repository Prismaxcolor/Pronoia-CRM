import { useState } from 'react';
import { X } from 'lucide-react';
import type { Banca } from '@shared/types/index.js';
import Modal from '../../components/Modal';
import { ajustarSaldoCuenta } from '../../services/banca-wallet-service';
import { estadoInicialIntento, entradaDeFallo, puedeIniciar, transicionIntento } from '../cochinito/formulario/intentos-logica';
import { errorDeMotivo, MOTIVO_MAXIMO, textoVistaPrevia, vistaPreviaAjuste } from './wallet-ajuste-saldo';
import { MONTO_OCULTO, formatearMonto } from './wallet-grupos';
import { esTipoDeuda } from './wallet-tipos-cuenta';
import { useWalletPrefsOpcional } from './wallet-prefs';

interface Props {
  banca: Banca;
  onClose: () => void;
  /** Se llama tras registrar el ajuste (o una respuesta repetida): quien abre recarga las cuentas. */
  onAjustado: (advertencia?: string) => void;
}

const nuevoId = (): string => crypto.randomUUID();
const ESTADOS_RECHAZO_CLARO = [400, 403, 404, 409, 422];
const INPUT = 'w-full rounded-lg border border-border bg-surface-alt px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400';

/**
 * "Ajustar saldo" (D-07 b): escribe el saldo correcto y el sistema registra un ingreso o egreso por la diferencia con la
 * categoría "Ajuste de saldo". No edita el saldo. TOCA DINERO: el mismo id de intento se conserva ante una duda de red.
 */
function AjustarSaldoDialogo({ banca, onClose, onAjustado }: Props) {
  const [objetivo, setObjetivo] = useState('');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [intento, setIntento] = useState(() => estadoInicialIntento(nuevoId()));
  const [enviando, setEnviando] = useState(false);
  // Con "Ocultar cantidades" activo, el saldo y la diferencia no se muestran salvo que se pida aquí mismo.
  const { ocultarCantidades } = useWalletPrefsOpcional();
  const [revelar, setRevelar] = useState(false);
  const ocultar = ocultarCantidades && !revelar;
  const permiteNegativo = esTipoDeuda(banca.tipoWallet);
  const vista = objetivo.trim() === '' ? null : vistaPreviaAjuste(banca.saldo, objetivo, permiteNegativo);
  const formato = (n: number) => (ocultar ? MONTO_OCULTO : formatearMonto(n, banca.moneda));

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeIniciar(intento)) return;
    const v = vistaPreviaAjuste(banca.saldo, objetivo, permiteNegativo);
    const errorMotivo = errorDeMotivo(motivo);
    if (!v.ok || errorMotivo) { setError(v.ok ? errorMotivo : v.error); return; }
    setError(null);
    setEnviando(true);
    setIntento(i => transicionIntento(i, { tipo: 'iniciar' }, nuevoId));
    const r = await ajustarSaldoCuenta(banca.id, {
      saldoObjetivo: v.objetivo, saldoActual: banca.saldo, motivo: motivo.trim(), clientRequestId: intento.id,
    });
    setEnviando(false);
    if (r.ok) {
      setIntento(i => transicionIntento(i, { tipo: 'exito' }, nuevoId));
      onAjustado(r.dato.advertencia);
      return;
    }
    const claro = r.status !== undefined && ESTADOS_RECHAZO_CLARO.includes(r.status);
    setIntento(i => transicionIntento(i, entradaDeFallo({ desconocido: !claro, status: r.status }), nuevoId));
    setError(claro ? r.error : `${r.error} No se sabe si el ajuste llegó a registrarse: revisa los registros de la cuenta antes de repetirlo.`);
  };

  return (
    <Modal onClose={onClose} bloqueado={enviando} ariaLabel={`Ajustar el saldo de ${banca.nombre}`} ancho="max-w-md">
      <div className="sticky top-0 flex items-center justify-between border-b border-border bg-surface p-5">
        <h2 className="text-lg font-bold text-text-primary">Ajustar saldo</h2>
        <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded text-text-muted hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
          <X size={20} />
        </button>
      </div>
      <form onSubmit={e => void enviar(e)} className="space-y-4 p-5">
        <p className="text-sm text-text-secondary">
          Escribe el saldo correcto de <strong>{banca.nombre}</strong> (hoy {formato(banca.saldo)}). El sistema registrará un movimiento por la diferencia; el saldo no se edita directamente.
          {ocultarCantidades && (
            <button type="button" onClick={() => setRevelar(v => !v)} aria-pressed={revelar} className="ml-2 text-xs font-medium text-brand-600 underline">
              {revelar ? 'Ocultar' : 'Mostrar'}
            </button>
          )}
        </p>
        <div>
          <label htmlFor="ajuste-saldo-objetivo" className="mb-1 block text-xs font-medium text-text-secondary">Saldo correcto ({banca.moneda})</label>
          <input id="ajuste-saldo-objetivo" type="text" inputMode="decimal" autoComplete="off" value={objetivo} disabled={intento.bloqueado}
            onChange={e => setObjetivo(e.target.value)} className={INPUT} placeholder="0.00" />
          {permiteNegativo && <p className="mt-1 text-xs text-text-muted">Esta cuenta es de deuda: puede quedar con saldo negativo (por ejemplo -250,00).</p>}
          {vista?.ok && <p className="mt-1 text-xs text-text-secondary" role="status">{textoVistaPrevia(vista, formato)}</p>}
          {vista && !vista.ok && <p className="mt-1 text-xs text-red-600" role="status">{vista.error}</p>}
        </div>
        <div>
          <label htmlFor="ajuste-saldo-motivo" className="mb-1 block text-xs font-medium text-text-secondary">Motivo (obligatorio)</label>
          <input id="ajuste-saldo-motivo" type="text" maxLength={MOTIVO_MAXIMO} value={motivo} disabled={intento.bloqueado}
            onChange={e => setMotivo(e.target.value)} className={INPUT} placeholder="Ej: diferencia al contar la caja" />
          <p className="mt-1 text-xs text-text-muted">Queda registrado quién hizo el ajuste y el motivo.</p>
        </div>
        {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600">{error}</div>}
        <div className="flex gap-3 pt-2">
          <button type="button" onClick={onClose} disabled={enviando} className="flex-1 rounded-lg border border-border py-2.5 text-sm font-medium text-text-secondary hover:bg-surface-hover">Cancelar</button>
          <button type="submit" disabled={enviando} className="flex-1 rounded-lg bg-brand-600 py-2.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">
            {enviando ? 'Guardando...' : 'Ajustar saldo'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default AjustarSaldoDialogo;
