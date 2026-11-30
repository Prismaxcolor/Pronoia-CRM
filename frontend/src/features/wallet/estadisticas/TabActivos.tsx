import { useMemo } from 'react';
import { formatearPct } from '../../../lib/formato';
import { defGrupo } from '../wallet-grupos';
import type { ContextoEstadisticas } from './contexto';
import { Aviso, AvisoTasa, TablaAccesible, Tarjeta, Vacio, Variacion } from './elementos';
import { resumenActivosApp, type GrupoActivoApp, type ResumenActivosApp } from './estadisticas-activos';
import {
  consultasDeSaldo, variacionDeGrupo, variacionesPorCuenta, type SaldoUnido, type VariacionCuenta,
} from './estadisticas-saldo-historico';
import { DonaW } from './graficas-w';
import { useSaldoHistorico, type EstadoSaldoHistorico } from './useSaldoHistorico';

const COLOR_OTROS_ACTIVOS = '#6B7280';
const PREGUNTA = '¿Qué porcentaje de mis activos financieros está invertido?';

type Variaciones = ReadonlyMap<string, VariacionCuenta>;

/** Pastilla con la variación del saldo en el período (EST-26). Mientras carga muestra "…"; si el saldo histórico falló, "---". */
function Pastilla({ pct, estado }: { pct: number | null; estado: EstadoSaldoHistorico['estado'] }) {
  return (
    <span className="inline-flex min-w-16 justify-center rounded-full bg-w-grupo px-2 py-0.5 text-xs">
      {estado === 'cargando' ? <span aria-label="Cargando la variación">…</span> : <Variacion pct={estado === 'listo' ? pct : null} sentido="ingreso" />}
    </span>
  );
}

interface PropsGrupo {
  g: GrupoActivoApp;
  ctx: ContextoEstadisticas;
  estado: EstadoSaldoHistorico['estado'];
  variaciones: Variaciones;
}

function GrupoActivos({ g, ctx, estado, variaciones }: PropsGrupo) {
  const ids = g.cuentas.map(c => c.id);
  return (
    <section aria-label={g.titulo}>
      <h3 className="mb-1 flex items-center justify-between gap-3 rounded-lg bg-w-grupo px-2 py-1.5 text-xs font-bold uppercase tracking-wide text-w-texto2">
        <span>{g.titulo}</span>
        <span className="flex items-center gap-2 tabular-nums">
          <span className="text-sm normal-case text-w-texto">{ctx.fmtCuentas(ids, g.totalUsd)}</span>
          <Pastilla pct={variacionDeGrupo(ids, variaciones)} estado={estado} />
        </span>
      </h3>
      {g.cuentas.length === 0 ? <p className="px-2 py-2 text-sm text-w-texto2">Sin cuentas en este grupo.</p> : (
        <ul aria-label={`Cuentas de ${g.titulo.toLowerCase()}`} className="divide-y divide-w-borde">
          {g.cuentas.map(c => (
            <li key={c.id} className="flex items-center justify-between gap-3 px-2 py-2 text-sm">
              <span className="min-w-0">
                <span className="block truncate">{c.nombre}</span>
                {c.moneda !== 'USD' && <span className="block text-xs text-w-texto2">{ctx.fmtCuenta(c.id, c.saldo, c.moneda)}</span>}
              </span>
              <span className="flex shrink-0 items-center gap-2 tabular-nums">
                <span className="font-medium">{c.usd === null ? '---' : ctx.fmtCuenta(c.id, c.usd)}</span>
                <Pastilla pct={variaciones.get(c.id)?.porcentaje ?? null} estado={estado} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Porcentaje invertido: arco con la dona solo si está entre 0 y 100 %; si es negativo (inversiones en rojo) o el total no es
 *  positivo se muestra solo el texto, sin arco (D-19: la app dibuja un arco verde con -19 %, no se copia). */
function Porcentaje({ r, ctx }: { r: ResumenActivosApp; ctx: ContextoEstadisticas }) {
  const texto = r.pctInversiones === null ? '--- %' : formatearPct(r.pctInversiones, 1);
  if (!r.mostrarArco) {
    return (
      <div className="flex flex-col items-center py-2" role="img" aria-label={`Porcentaje invertido: ${texto}`}>
        <span className="text-3xl font-bold tabular-nums">{texto}</span>
        <span className="text-xs text-w-texto2">en inversiones</span>
        {r.pctInversiones !== null && <span className="mt-1 max-w-xs text-center text-xs text-w-texto2">Las inversiones suman menos de cero o más que el total, por eso no hay arco que dibujar.</span>}
      </div>
    );
  }
  const otros = Math.max(0, r.totalUsd - r.inversionesUsd);
  return (
    <DonaW
      items={[{ etiqueta: 'Inversiones', valor: r.inversionesUsd, color: defGrupo('inversiones').color }, { etiqueta: 'Otros activos financieros', valor: otros, color: COLOR_OTROS_ACTIVOS }]}
      fmt={v => ctx.fmt(v)}
      etiquetaAria={`${texto} de los activos financieros está en inversiones`}
      centro={<><span className="text-xl font-bold tabular-nums">{texto}</span><span className="text-[11px] text-w-texto2">en inversiones</span></>}
    />
  );
}

function Avisos({ r, ctx, estado, recargar, sinTasas }: { r: ResumenActivosApp; ctx: ContextoEstadisticas; estado: EstadoSaldoHistorico['estado']; recargar?: () => void; sinTasas?: boolean }) {
  return (
    <>
      <p className="mt-3 text-xs text-w-texto2">
        Activos financieros = todas tus cuentas menos las de tipo Préstamo, con sus saldos negativos.
        {r.prestamosExcluidos > 0 && ` ${r.prestamosExcluidos === 1 ? '1 cuenta de tipo Préstamo no cuenta' : `${r.prestamosExcluidos} cuentas de tipo Préstamo no cuentan`}.`}
        {' '}Los proveedores y clientes con saldo no son cuentas propias y no entran.
      </p>
      {!r.tipoDisponible && <Aviso>Todavía no se puede distinguir el tipo de cuenta (Préstamo y otros): el total incluye todas las cuentas. Se corregirá cuando se aplique la actualización de tipos de cuenta.</Aviso>}
      <AvisoTasa omitidas={r.omitidas} cargando={ctx.cargandoTasas} />
      {r.omitidas > 0 && !ctx.cargandoTasas && <Aviso>El total y los grupos son parciales: las cuentas sin equivalente en USD están excluidas y su variación aparece como «---».</Aviso>}
      {sinTasas && <Aviso>No se pudieron leer las tasas de cambio: las cuentas en bolívares no tienen variación en el período.</Aviso>}
      {estado === 'error' && (
        <Aviso>
          No se pudieron cargar las variaciones del período (aparecen como «---»).{' '}
          {recargar && <button type="button" onClick={recargar} className="underline focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento">Reintentar</button>}
        </Aviso>
      )}
    </>
  );
}

/** Pestaña ACTIVOS como la app (EST-25, EST-26): total de cuentas sin las de tipo Préstamo, porcentaje invertido (sin arco si es
 *  negativo, D-19) y dos grupos con la variación del saldo de cada cuenta en el período. Las cuentas elegidas en la hoja la filtran. */
export default function TabActivos({ ctx }: { ctx: ContextoEstadisticas }) {
  const r = useMemo(() => resumenActivosApp(ctx.bancas, ctx.tasaBinance), [ctx.bancas, ctx.tasaBinance]);
  const c = useMemo(() => consultasDeSaldo(ctx.seleccion, ctx.rango, ctx.hoy, 'puntos'), [ctx.seleccion, ctx.rango, ctx.hoy]);
  const h = useSaldoHistorico(c.consultas, ctx.cuentasElegidas, c.ref);
  const unido: SaldoUnido | null = h.estado === 'listo' ? h.datos : null;
  const variaciones = useMemo<Variaciones>(() => (unido ? variacionesPorCuenta(unido, c) : new Map()), [unido, c]);
  const hayCuentas = r.grupos.some(g => g.cuentas.length > 0);
  const filasAccesibles = r.grupos.flatMap(g => g.cuentas.map(x => [x.nombre, x.usd === null ? '---' : ctx.fmtCuenta(x.id, x.usd), g.titulo]));
  return (
    <div className="space-y-4">
      <Tarjeta titulo="Activos financieros" pregunta={PREGUNTA} claveImagen={`${h.estado}`}>
        {!hayCuentas ? (
          <>
            <Vacio titulo="No hay cuentas de activos" detalle="Cuando tengas cuentas (que no sean de tipo Préstamo) verás aquí cuánto está invertido." />
            <Avisos r={r} ctx={ctx} estado={h.estado} />
          </>
        ) : (
          <>
            <p className="text-xs uppercase tracking-wide text-w-texto2">Hoy</p>
            <Porcentaje r={r} ctx={ctx} />
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-w-texto2">Total de activos financieros</dt><dd className="text-lg font-bold tabular-nums">{ctx.fmtCuentas(r.grupos.flatMap(g => g.cuentas.map(x => x.id)), r.totalUsd)}</dd></div>
              <div><dt className="text-w-texto2">Inversiones</dt><dd className="text-lg font-bold tabular-nums">{ctx.fmtCuentas(r.grupos[0].cuentas.map(x => x.id), r.inversionesUsd)}</dd></div>
            </dl>
            <Avisos r={r} ctx={ctx} estado={h.estado} recargar={h.estado === 'error' ? h.recargar : undefined} sinTasas={unido?.tasasNoDisponibles} />
          </>
        )}
      </Tarjeta>
      {hayCuentas && (
        <Tarjeta titulo="Activos por grupo" pregunta="¿Cuánto varió cada cuenta en el período?" claveImagen={h.estado}>
          <p className="mb-3 text-xs uppercase tracking-wide text-w-texto2">{ctx.tituloPeriodo}</p>
          <div className="space-y-4">{r.grupos.map(g => <GrupoActivos key={g.clave} g={g} ctx={ctx} estado={h.estado} variaciones={variaciones} />)}</div>
          <TablaAccesible titulo="Saldo de cada cuenta de activos en USD" columnas={['Cuenta', 'Saldo en USD', 'Grupo']} filas={filasAccesibles} />
        </Tarjeta>
      )}
    </div>
  );
}
