import SelectLegible from '../../components/SelectLegible';
import Switch from '../../components/Switch';
import { DEF_TIPOS_WALLET, type TipoWallet } from '../wallet/wallet-tipos-cuenta';

export interface EstadoCamposWallet {
  tipoWallet: TipoWallet | '';
  numeroCuenta: string;
  /** Solo al crear: la cuenta nace con este saldo (un ingreso de apertura). */
  valorInicial: string;
  minimoActivo: boolean;
  minimo: string;
  maximoActivo: boolean;
  maximo: string;
}

interface Props {
  estado: EstadoCamposWallet;
  onCambiar: (nuevo: EstadoCamposWallet) => void;
  claseInput: string;
  moneda: string;
  /** Solo al crear se ofrece el valor inicial (después se usa "Ajustar saldo"). */
  creando: boolean;
  /** El valor inicial es un ajuste de saldo: solo lo ofrece quien puede ajustar (superadmin). */
  permitirValorInicial: boolean;
  /** false = la migración de tipos y umbrales aún no está aplicada: se avisa y los campos quedan en solo lectura. */
  disponible: boolean;
}

const MENSAJE_PENDIENTE =
  'Los tipos de cuenta, el número de cuenta y los saldos mínimo y máximo aún no están habilitados en la base de datos. Pide que se aplique la migración de cuentas; mientras tanto la cuenta se guarda sin esos datos.';

function Umbral({ id, etiqueta, ayuda, activo, valor, onActivo, onValor, claseInput, moneda, disabled }: {
  id: string; etiqueta: string; ayuda: string; activo: boolean; valor: string; moneda: string; claseInput: string; disabled: boolean;
  onActivo: (v: boolean) => void; onValor: (v: string) => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium text-text-primary">{etiqueta}</label>
        <Switch id={id} checked={activo} onChange={onActivo} disabled={disabled} />
      </div>
      <p className="mt-0.5 text-xs text-text-muted">{ayuda}</p>
      {activo && (
        <input type="text" inputMode="decimal" autoComplete="off" value={valor} onChange={e => onValor(e.target.value)} disabled={disabled}
          className={`${claseInput} mt-2`} placeholder="0.00" aria-label={`${etiqueta} (${moneda})`} />
      )}
    </div>
  );
}

/** Campos de cuenta de la Wallet nueva: tipo (10), número de cuenta, valor inicial y saldo mínimo/máximo (aviso en pantalla, apagados por defecto). */
function BancaWalletCampos({ estado, onCambiar, claseInput, moneda, creando, permitirValorInicial, disponible }: Props) {
  const poner = (parcial: Partial<EstadoCamposWallet>) => onCambiar({ ...estado, ...parcial });
  const bloqueado = !disponible;
  return (
    <div className="space-y-4">
      {bloqueado && <p role="status" className="rounded-lg border border-border bg-surface-alt p-3 text-xs text-text-secondary">{MENSAJE_PENDIENTE}</p>}
      <div>
        <label htmlFor="banca-tipo-wallet" className="mb-1 block text-xs font-medium text-text-secondary">Tipo de cuenta</label>
        <SelectLegible id="banca-tipo-wallet" value={estado.tipoWallet} disabled={bloqueado}
          onChange={e => poner({ tipoWallet: e.target.value as TipoWallet | '' })} className={claseInput}>
          <option value="">Automático según el tipo de banca</option>
          {DEF_TIPOS_WALLET.map(t => <option key={t.clave} value={t.clave}>{t.etiqueta}</option>)}
        </SelectLegible>
        <p className="mt-1 text-xs text-text-muted">Define el ícono y el grupo en la Wallet nueva (Tarjeta, Bono, Seguro, Préstamo e Hipoteca van en "Otro").</p>
      </div>
      <div>
        <label htmlFor="banca-numero-cuenta" className="mb-1 block text-xs font-medium text-text-secondary">
          Número de cuenta bancaria <span className="text-text-muted">(opcional)</span>
        </label>
        <input id="banca-numero-cuenta" type="text" maxLength={40} value={estado.numeroCuenta} disabled={bloqueado}
          onChange={e => poner({ numeroCuenta: e.target.value })} className={claseInput} autoComplete="off" />
      </div>
      {creando && permitirValorInicial && (
        <div>
          <label htmlFor="banca-valor-inicial" className="mb-1 block text-xs font-medium text-text-secondary">
            Valor inicial ({moneda}) <span className="text-text-muted">(opcional)</span>
          </label>
          <input id="banca-valor-inicial" type="text" inputMode="decimal" autoComplete="off" value={estado.valorInicial}
            onChange={e => poner({ valorInicial: e.target.value })} className={claseInput} placeholder="0.00" />
          <p className="mt-1 text-xs text-text-muted">Si lo indicas, se registra un ingreso de apertura con la categoría "Ajuste de saldo".</p>
        </div>
      )}
      <Umbral id="banca-saldo-minimo" etiqueta="Saldo mínimo" ayuda="Avisa en pantalla cuando el saldo caiga por debajo de esta cantidad." activo={estado.minimoActivo}
        valor={estado.minimo} onActivo={v => poner({ minimoActivo: v })} onValor={v => poner({ minimo: v })} claseInput={claseInput} moneda={moneda} disabled={bloqueado} />
      <Umbral id="banca-saldo-maximo" etiqueta="Saldo máximo" ayuda="Avisa en pantalla cuando el saldo supere esta cantidad." activo={estado.maximoActivo}
        valor={estado.maximo} onActivo={v => poner({ maximoActivo: v })} onValor={v => poner({ maximo: v })} claseInput={claseInput} moneda={moneda} disabled={bloqueado} />
    </div>
  );
}

export default BancaWalletCampos;
