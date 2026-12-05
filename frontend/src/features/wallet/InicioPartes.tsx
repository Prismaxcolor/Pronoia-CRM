import { nombreOperacion } from '../../lib/operacion-galpon';
import { Link } from 'react-router-dom';
import { ArrowLeftRight, Info, Landmark, ListOrdered, TrendingUp, X, type LucideIcon } from 'lucide-react';
import type { Banca } from '@shared/types/index.js';
import { TarjetaKpi } from '../../components/ui';
import type { EstadoTasasUsd } from '../cochinito/equivalente-usd';
import { totalesPorMoneda, rutaRegistros } from './wallet-cuentas-logica';
import { ATAJOS_INICIO, type ClaveAtajo } from './inicio-estado-cuenta';
import { MONTO_OCULTO, formatearMonto, totalEnUsd } from './wallet-grupos';
import { textoCuentasSeleccionadas } from './wallet-prefs';
import { totalInicioVista, type EntradaTotalInicio, type TotalInicioVista } from './saldo/inicio-total-logica';

const CHIP = 'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-surface px-3 py-2 text-sm font-medium text-text-primary hover:bg-surface-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400';
const BOTON_SEL = 'inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-text-primary hover:bg-surface-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400';

function notaDeTasa(base: readonly Banca[], tasas: EstadoTasasUsd, omitidas: number): string | null {
  const hayBs = base.some(c => c.moneda === 'VES');
  if (tasas.cargando && hayBs) return 'Calculando el equivalente de las cuentas en Bs…';
  if (omitidas === 0) return null;
  const motivo = hayBs && !tasas.tasas.binance ? 'falta la tasa Binance' : 'su moneda no tiene conversión a USD';
  return `${omitidas} ${omitidas === 1 ? 'cuenta no suma' : 'cuentas no suman'}: ${motivo}.`;
}

interface ResumenProps {
  base: readonly Banca[];
  totalCuentas: number;
  cantidadSeleccionadas: number;
  tasas: EstadoTasasUsd;
  ocultar: boolean;
  /** Terceros (clientes y proveedores) ya leídos y con permisos aplicados; ausente = solo cajas. Ver `totalInicioVista`. */
  terceros?: { permisos: EntradaTotalInicio['permisos']; datos: EntradaTotalInicio['terceros'] };
}

const monto = (valor: number, ocultar: boolean): string => (ocultar ? MONTO_OCULTO : formatearMonto(valor, 'USD'));

function DesgloseTerceros({ vista, ocultar }: { vista: TotalInicioVista; ocultar: boolean }) {
  return (
    <dl aria-label="Desglose del total" className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-t border-border pt-3 text-sm tabular-nums">
      <dt className="text-text-secondary">Cajas (cuentas propias)</dt>
      <dd className="text-right font-medium text-text-primary">{monto(vista.cajasUsd, ocultar)}</dd>
      <dt className="text-text-secondary">{vista.etiquetaTerceros ?? 'Terceros'}</dt>
      <dd className="text-right font-medium text-text-primary">{monto(vista.tercerosUsd ?? 0, ocultar)}</dd>
    </dl>
  );
}

/** Saldo total: cada moneda en su propia unidad y, aparte, el equivalente total en USD con su aviso de tasa.
 *  Con permiso para ver terceros y sin cuentas elegidas, el total los incluye (INI-24) y se rotula con y sin terceros. */
export function ResumenSaldo({ base, totalCuentas, cantidadSeleccionadas, tasas, ocultar, terceros }: ResumenProps) {
  const total = totalEnUsd(base, tasas.tasas.binance?.tasa);
  const porMoneda = totalesPorMoneda(base);
  const nota = notaDeTasa(base, tasas, total.omitidas);
  const vista = totalInicioVista({
    cajasUsd: total.totalUsd,
    hayCuentasSeleccionadas: cantidadSeleccionadas > 0,
    permisos: terceros?.permisos ?? { proveedores: false, clientes: false },
    terceros: terceros?.datos ?? { totalUsd: 0, cargando: false, fuentesConError: [] },
  });
  const conTerceros = vista.estado === 'con-terceros';
  const titulo = cantidadSeleccionadas > 0
    ? `Selección (${cantidadSeleccionadas} ${cantidadSeleccionadas === 1 ? 'cuenta' : 'cuentas'})`
    : conTerceros ? `Saldo total con terceros · ${totalCuentas} cuentas` : `Saldo total · ${totalCuentas} cuentas`;
  return (
    <section aria-label="Saldo total" className="mb-5">
      <TarjetaKpi
        titulo={titulo}
        valor={monto(vista.totalUsd, ocultar)}
        unidad="USD equivalente"
        subtitulo={conTerceros
          ? `Suma las cajas y los saldos de clientes y proveedores del lado de ${nombreOperacion}. Las cuentas en Bs usan la tasa Binance.`
          : 'Las cuentas en Bs se convierten a la tasa Binance del momento; los montos por moneda no se mezclan.'}
      >
        {conTerceros && <DesgloseTerceros vista={vista} ocultar={ocultar} />}
        {vista.nota && <p role="status" className="mt-2 text-xs text-text-secondary">{vista.nota}</p>}
        {porMoneda.length > 0 && (
          <ul aria-label="Saldo por moneda" className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-border pt-3 text-sm tabular-nums">
            {porMoneda.map(t => (
              <li key={t.moneda}>
                <span className="text-text-secondary">{t.moneda === 'VES' ? 'Bs' : t.moneda}: </span>
                <span className="font-medium text-text-primary">{ocultar ? MONTO_OCULTO : formatearMonto(t.total, t.moneda)}</span>
              </li>
            ))}
          </ul>
        )}
        {nota && <p className="mt-2 text-xs text-text-secondary">{nota}</p>}
      </TarjetaKpi>
    </section>
  );
}

interface BarraProps {
  ids: readonly string[];
  /** "Seleccionar todo" = quitar el filtro y volver a ver todas las cuentas. */
  onSeleccionarTodo: () => void;
  onDetalle: () => void;
}

/**
 * Acciones bajo el mosaico, como en la app: "Registros" (todas las cuentas o las elegidas); "Detalle de la cuenta" solo
 * con exactamente una cuenta elegida; "Seleccionar todo" solo mientras haya una selección.
 */
export function BarraSeleccion({ ids, onSeleccionarTodo, onDetalle }: BarraProps) {
  return (
    <div role="group" aria-label="Acciones de la selección" className="mb-3 mt-3 flex flex-wrap items-center gap-2">
      {ids.length > 0 && (
        <button type="button" onClick={onSeleccionarTodo} className="mr-auto text-sm text-w-acento underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
          Seleccionar todo
        </button>
      )}
      {ids.length === 1 && (
        <button type="button" onClick={onDetalle} className={BOTON_SEL}>
          <Info size={16} aria-hidden="true" /> Detalle de la cuenta
        </button>
      )}
      <Link to={rutaRegistros(ids)} className={`${BOTON_SEL} ${ids.length === 0 ? 'ml-auto' : ''}`}>
        <ListOrdered size={16} aria-hidden="true" /> Registros
      </Link>
    </div>
  );
}

interface PildoraProps {
  cantidad: number;
  onQuitar: () => void;
}

/** Píldora flotante de la selección múltiple ("N cuentas seleccionadas" con ✕ para volver a "Todo"). */
export function PildoraSeleccion({ cantidad, onQuitar }: PildoraProps) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-4">
      <div role="status" className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-w-acento py-1.5 pl-4 pr-1.5 text-sm font-medium text-w-sobre-acento shadow-lg">
        <span>{textoCuentasSeleccionadas(cantidad)}</span>
        <button
          type="button"
          onClick={onQuitar}
          aria-label="Quitar la selección y ver todas las cuentas"
          className="rounded-full p-1.5 hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

const ICONO_ATAJO: Readonly<Record<ClaveAtajo, LucideIcon>> = { cuentas: Landmark, saldo: TrendingUp, tasas: ArrowLeftRight };

/** Atajos bajo el mosaico (como la barra de chips de la app): solo los que existen en la Wallet de Pronoia. */
export function AtajosInicio() {
  return (
    <nav aria-label="Atajos" className="mb-5 flex gap-2 overflow-x-auto border-t border-w-borde pt-3 scrollbar-none">
      {ATAJOS_INICIO.map(a => {
        const Icono = ICONO_ATAJO[a.clave];
        return (
          <Link key={a.clave} to={a.to} className={CHIP}>
            <Icono size={16} aria-hidden="true" className="text-w-acento" /> {a.etiqueta}
          </Link>
        );
      })}
    </nav>
  );
}
