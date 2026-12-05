import { useMemo } from 'react';
import { formatearPct } from '../../../lib/formato';
import type { ContextoEstadisticas } from './contexto';
import { AvisoTasa, ListaBarras, TablaAccesible, Tarjeta, Vacio, type FilaBarra } from './elementos';
import { defGrupo } from '../wallet-grupos';
import TendenciaSaldo from './TendenciaSaldo';
import { rutaRegistros } from './estadisticas-enlaces';
import { anchoBarraSaldo, listaSaldoPorCuentas, saldoPorMoneda, saldosPorCuenta, type SaldoCuenta } from './estadisticas-saldos';

// La tendencia y su variación vienen del saldo histórico del servidor (TendenciaSaldo.tsx); las listas de abajo son los saldos de hoy.

const COLOR_NEGATIVO = 'var(--color-w-negativo)';
const COLOR_MONEDA: Readonly<Record<string, string>> = { USD: 'var(--color-w-acento)', VES: '#FFB300' };
const NOMBRE_MONEDA: Readonly<Record<string, string>> = { USD: 'Dólares (USD)', VES: 'Bolívares (Bs)' };

function filaCuenta(c: SaldoCuenta, ctx: ContextoEstadisticas, maximo: number, negativa: boolean): FilaBarra {
  const nativo = c.moneda === 'USD' ? undefined : ctx.fmtCuenta(c.id, c.saldo, c.moneda);
  const partes = [defGrupo(c.grupo).etiqueta, nativo, c.usd === null ? 'sin equivalente en USD' : undefined].filter(Boolean);
  return {
    clave: c.id,
    etiqueta: c.nombre,
    detalle: partes.join(' · '),
    valorTxt: c.usd === null ? '---' : ctx.fmtCuenta(c.id, c.usd),
    pct: anchoBarraSaldo(c.usd, maximo),
    color: negativa ? COLOR_NEGATIVO : c.colorCuenta,
    enlace: rutaRegistros({ banca: c.id, periodo: ctx.enlace }),
    enlaceAria: `Ver los registros de ${c.nombre}`,
  };
}

/** EST-07: UNA sola lista, como la app: primero las cuentas con saldo a favor y, bajo "SALDO NEGATIVO", las que están en rojo.
 *  Cada barra es relativa al mayor de SU grupo. Se conservan los enlaces a Registros (extra del sistema). */
function SaldoPorCuentas({ ctx, filas }: { ctx: ContextoEstadisticas; filas: readonly SaldoCuenta[] }) {
  const total = useMemo(() => saldoPorMoneda(ctx.bancas, ctx.tasaBinance), [ctx.bancas, ctx.tasaBinance]);
  const lista = useMemo(() => listaSaldoPorCuentas(filas), [filas]);
  const positivas = lista.positivas.map(f => filaCuenta(f, ctx, lista.maxPositivo, false));
  const negativas = lista.negativas.map(f => filaCuenta(f, ctx, lista.maxNegativo, true));
  return (
    <Tarjeta titulo="Saldo por cuentas" pregunta="¿En qué cuentas tengo la mayoría de mi dinero?">
      <p className="text-xs uppercase tracking-wide text-w-texto2">Total en USD</p>
      <p className="mb-4 text-2xl font-bold tabular-nums">{ctx.fmtCuentas(ctx.bancas.map(b => b.id), total.totalUsd)}</p>
      {positivas.length > 0 && <ListaBarras filas={positivas} etiquetaAria="Cuentas con saldo a favor, de mayor a menor (tocar una cuenta abre sus registros)" />}
      {negativas.length > 0 && (
        <section aria-labelledby="est-saldo-negativo" className={positivas.length > 0 ? 'mt-4' : undefined}>
          <h3 id="est-saldo-negativo" className="mb-1 rounded-lg bg-w-grupo px-2 py-1.5 text-xs font-bold uppercase tracking-wide text-w-texto2">Saldo negativo</h3>
          <p className="mb-2 px-2 text-xs text-w-texto2">
            {negativas.length === 1 ? '1 cuenta tiene' : `${negativas.length} cuentas tienen`} saldo negativo: ha salido más dinero del que se registró como entrada. Revisa si falta registrar un ingreso o una transferencia.
          </p>
          <ListaBarras filas={negativas} etiquetaAria="Cuentas con saldo negativo, de mayor a menor magnitud (tocar una cuenta abre sus registros)" />
        </section>
      )}
      <p className="mt-2 text-xs text-w-texto2">Cada barra usa el color de su cuenta (rojo en las negativas) y mide contra la mayor de su grupo.</p>
      <AvisoTasa omitidas={total.omitidas} cargando={ctx.cargandoTasas} />
    </Tarjeta>
  );
}

function SaldoPorMonedas({ ctx }: { ctx: ContextoEstadisticas }) {
  const r = useMemo(() => saldoPorMoneda(ctx.bancas, ctx.tasaBinance), [ctx.bancas, ctx.tasaBinance]);
  const conPct = r.partes.every(p => p.pct !== null) && r.partes.length > 0;
  // El saldo de una moneda con UNA sola cuenta es el de esa cuenta: respeta su ojo cerrado.
  const fmtMoneda = (moneda: string, saldo: number): string => ctx.fmtCuentas(ctx.bancas.filter(b => b.moneda === moneda).map(b => b.id), saldo, moneda);
  return (
    <Tarjeta titulo="Saldo por monedas" pregunta="¿Cuánto tengo en monedas extranjeras?">
      {r.partes.length === 0 ? <Vacio titulo="No hay cuentas" detalle="Sin cuentas no hay saldos que repartir por moneda." /> : (
        <>
          {conPct && (
            <div className="mb-3 flex h-4 overflow-hidden rounded-full bg-w-grupo" role="img" aria-label={`Reparto del saldo: ${r.partes.map(p => `${NOMBRE_MONEDA[p.moneda] ?? p.moneda} ${formatearPct(p.pct ?? 0, 1)}`).join(', ')}`}>
              {r.partes.map(p => <div key={p.moneda} style={{ width: `${p.pct}%`, backgroundColor: COLOR_MONEDA[p.moneda] ?? 'var(--color-w-texto2)' }} />)}
            </div>
          )}
          <ul className="space-y-2 text-sm">
            {r.partes.map(p => (
              <li key={p.moneda} className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2">
                  <span aria-hidden="true" className="h-3 w-3 rounded-sm" style={{ backgroundColor: COLOR_MONEDA[p.moneda] ?? 'var(--color-w-texto2)' }} />
                  {NOMBRE_MONEDA[p.moneda] ?? p.moneda} <span className="text-xs text-w-texto2">· {p.cuentas} {p.cuentas === 1 ? 'cuenta' : 'cuentas'}</span>
                </span>
                <span className="tabular-nums"><span className="font-medium">{fmtMoneda(p.moneda, p.saldo)}</span>{p.pct !== null && <span className="text-w-texto2"> · {formatearPct(p.pct, 1)}</span>}</span>
              </li>
            ))}
          </ul>
          {!conPct && <p className="mt-3 text-xs text-w-texto2">No se muestran proporciones: falta la tasa Binance para comparar Bs con USD.</p>}
          <p className="mt-3 text-xs text-w-texto2">Cada saldo está en su propia moneda; solo las proporciones y el total usan la tasa Binance. Las proporciones cuentan saldos a favor.</p>
          <TablaAccesible titulo="Saldo por moneda" columnas={['Moneda', 'Saldo', 'Cuentas']} filas={r.partes.map(p => [p.moneda, fmtMoneda(p.moneda, p.saldo), String(p.cuentas)])} />
        </>
      )}
    </Tarjeta>
  );
}

/** Pestaña SALDO. */
export default function TabSaldo({ ctx }: { ctx: ContextoEstadisticas }) {
  const filas = useMemo(() => saldosPorCuenta(ctx.bancas, ctx.tasaBinance), [ctx.bancas, ctx.tasaBinance]);
  if (filas.length === 0) return <Tarjeta titulo="Saldo por cuentas" pregunta="¿En qué cuentas tengo la mayoría de mi dinero?"><Vacio titulo="Aún no hay cuentas" detalle="Crea una cuenta, o quita la selección de cuentas, para ver cómo se reparte tu saldo." /></Tarjeta>;
  return (
    <div className="space-y-4">
      <TendenciaSaldo ctx={ctx} />
      <SaldoPorCuentas ctx={ctx} filas={filas} />
      <SaldoPorMonedas ctx={ctx} />
    </div>
  );
}
