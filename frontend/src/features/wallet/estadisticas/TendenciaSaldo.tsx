import { useMemo } from 'react';
import { formatearFecha } from '../../../lib/formato';
import type { ContextoEstadisticas } from './contexto';
import { Aviso, Tarjeta, Vacio, Variacion } from './elementos';
import { consultasDeSaldo, cuentasDescuadradas, tendenciaDeSaldo, type SaldoUnido, type TendenciaSaldo as Tendencia } from './estadisticas-saldo-historico';
import GraficaSaldo from './graficas-saldo';
import { useSaldoHistorico } from './useSaldoHistorico';

const TITULO = 'Tendencia del saldo';
const PREGUNTA = '¿Tengo más dinero que antes?';

function Cargando() {
  return <div aria-busy="true" aria-label="Cargando la tendencia del saldo" className="h-48 animate-pulse rounded-xl bg-w-grupo" />;
}

function ErrorCarga({ mensaje, onReintentar }: { mensaje: string; onReintentar: () => void }) {
  return (
    <div role="alert" className="py-6 text-center">
      <p className="font-medium">No se pudo cargar la tendencia del saldo</p>
      <p className="mt-1 text-sm text-w-texto2">{mensaje} Esto no significa que el saldo sea cero.</p>
      <button type="button" onClick={onReintentar}
        className="mt-3 rounded-lg bg-w-acento px-4 py-2 text-sm font-medium text-w-sobre-acento focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento focus-visible:ring-offset-2 focus-visible:ring-offset-w-tarjeta">
        Reintentar
      </button>
    </div>
  );
}

const RAZON_SIN_VARIACION: Readonly<Record<NonNullable<Tendencia['razonSinVariacion']>, string>> = {
  'sin-base': 'No hay un saldo de comparación (cero o sin dato) en',
  'base-parcial': 'El saldo de comparación de',
  'actual-parcial': 'El saldo actual',
  'sin-tasas': 'No se pudieron leer las tasas de cambio para',
};

/** Texto de por qué falta la variación; nunca se muestra una variación calculada con un total parcial. */
function textoSinVariacion(t: Tendencia, base: string): string | null {
  if (t.razonSinVariacion === null) return null;
  const parcial = 'deja fuera cuentas sin equivalente en USD, así que no se compara';
  switch (t.razonSinVariacion) {
    case 'sin-base': return `${RAZON_SIN_VARIACION['sin-base']} ${formatearFecha(base)}.`;
    case 'base-parcial': return `${RAZON_SIN_VARIACION['base-parcial']} ${formatearFecha(base)} ${parcial}.`;
    case 'actual-parcial': return `${RAZON_SIN_VARIACION['actual-parcial']} ${parcial}.`;
    case 'sin-tasas': return `${RAZON_SIN_VARIACION['sin-tasas']} comparar.`;
  }
}

/** Avisos discretos. Se distinguen DOS cosas: "usa la última tasa conocida" (la cuenta SÍ está en el total, con una tasa de otro
 *  día) y "cuenta excluida del total" (sin equivalente en USD: NO suma). PRIVACIDAD: el aviso de cuentas que no cuadran solo
 *  existe para quien ve todos los movimientos (`ocultaMovimientos === false`) y nunca explica por qué. */
function Avisos({ t, ctx, datos, fechaRef }: { t: Tendencia; ctx: ContextoEstadisticas; datos: SaldoUnido; fechaRef: string }) {
  const descuadradas = cuentasDescuadradas(datos, fechaRef, ctx.hoy);
  return (
    <>
      {datos.tasasNoDisponibles && (
        <Aviso>No se pudieron leer las tasas de cambio: las cuentas en bolívares NO están en el total de la curva ni en su variación. El total es parcial.</Aviso>
      )}
      {!datos.tasasNoDisponibles && t.cuentasSinConversion > 0 && (
        <Aviso>{t.cuentasSinConversion === 1 ? '1 cuenta está excluida' : `${t.cuentasSinConversion} cuentas están excluidas`} del total porque no tiene{t.cuentasSinConversion === 1 ? '' : 'n'} equivalente en USD. El total es parcial.</Aviso>
      )}
      {t.puntosSinTasa > 0 && (
        <Aviso>
          {t.puntosSinTasa === 1 ? '1 día (marcado con un anillo) usa' : `${t.puntosSinTasa} días (marcados con un anillo) usan`} la última tasa conocida en vez de la del día para las cuentas en Bs. Esas cuentas SÍ están en el total; no se inventó ninguna tasa.
        </Aviso>
      )}
      {t.diasSinDato > 0 && <Aviso>{t.diasSinDato === 1 ? 'Falta 1 día' : `Faltan ${t.diasSinDato} días`} en la serie; no se rellenan con ceros.</Aviso>}
      {descuadradas.length > 0 && (
        <Aviso>La curva no cuadra con el saldo actual de {descuadradas.length === 1 ? 'una cuenta' : `${descuadradas.length} cuentas`} ({descuadradas.map(c => c.nombre).join(', ')}). Puede diferir un poco del saldo por cuentas.</Aviso>
      )}
    </>
  );
}

interface PropsCuerpo { ctx: ContextoEstadisticas; t: Tendencia; datos: SaldoUnido; fechaRef: string; base: string }

function Cuerpo({ ctx, t, datos, fechaRef, base }: PropsCuerpo) {
  if (t.puntos.length === 0) {
    return <Vacio titulo="Sin datos de saldo en este período" detalle="El servidor no devolvió saldos para estas fechas o cuentas." />;
  }
  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <div>
          <p className="text-xs uppercase tracking-wide text-w-texto2">{fechaRef === ctx.hoy ? 'Hoy' : formatearFecha(fechaRef)} · {ctx.tituloPeriodo}</p>
          <p className="text-2xl font-bold tabular-nums">{t.actual === null ? '---' : ctx.fmt(t.actual)}</p>
        </div>
        <p className="text-sm text-w-texto2">
          vs período anterior: <Variacion pct={t.variacion} sentido="ingreso" />
          <span className="block text-xs">
            {textoSinVariacion(t, base) ?? `Contra el saldo del ${formatearFecha(base)}: ${t.base === null ? '---' : ctx.fmt(t.base)}`}
          </span>
        </p>
      </div>
      <div className="mt-3">
        <GraficaSaldo puntos={t.puntos} terminaHoy={fechaRef === ctx.hoy} ocultar={ctx.ocultar} fmt={v => ctx.fmt(v)} etiquetaAria="Saldo total en USD, día a día" />
      </div>
      <p className="mt-2 text-xs text-w-texto2">Cada punto es el saldo al cierre de un día. Toca o pasa el cursor sobre un día (o usa las flechas) para ver su monto. Montos en USD.</p>
      <Avisos t={t} ctx={ctx} datos={datos} fechaRef={fechaRef} />
    </>
  );
}

/** EST-01 y EST-02: curva del saldo total en USD del período (de los saldos iniciales y los movimientos acumulados) con la variación
 *  "vs período anterior" de la app. Respeta las cuentas de la hoja y "Ocultar cantidades". */
export default function TendenciaSaldo({ ctx }: { ctx: ContextoEstadisticas }) {
  const c = useMemo(() => consultasDeSaldo(ctx.seleccion, ctx.rango, ctx.hoy, 'serie'), [ctx.seleccion, ctx.rango, ctx.hoy]);
  const h = useSaldoHistorico(c.consultas, ctx.cuentasElegidas, c.ref);
  const t = useMemo(() => (h.estado === 'listo' ? tendenciaDeSaldo(h.datos, ctx.rango, c) : null), [h, ctx.rango, c]);
  return (
    <Tarjeta titulo={TITULO} pregunta={PREGUNTA} claveImagen={h.estado}>
      {h.estado === 'cargando' && <Cargando />}
      {h.estado === 'error' && <ErrorCarga mensaje={h.mensaje} onReintentar={h.recargar} />}
      {h.estado === 'listo' && t && <Cuerpo ctx={ctx} t={t} datos={h.datos} fechaRef={c.ref} base={c.base} />}
    </Tarjeta>
  );
}
