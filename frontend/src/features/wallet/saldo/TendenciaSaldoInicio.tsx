import { useMemo } from 'react';
import { Variacion } from '../estadisticas/elementos';
import { tituloPeriodo } from '../wallet-periodos';
import { useHoyNegocio } from '../useHoyNegocio';
import GraficaSaldo from './GraficaSaldo';
import {
  avisoDiferencia, avisosDeTasa, banderasSaldo, estadoGrafica, puntosDeTotal, rangoTendencia, textoMontoGrafica, variacionVista,
} from './saldo-grafica-logica';
import { useSaldoHistorico } from './useSaldoHistorico';

interface Props {
  /** Cuentas elegidas en el Inicio; vacío = todas las que el usuario ve. */
  idsSeleccionados: readonly string[];
  /** Sube cuando el Inicio crea, edita o anula un registro: la tendencia se pide de nuevo. */
  version: number;
  ocultar: boolean;
}

const TARJETA = 'mb-5 rounded-2xl bg-w-tarjeta p-4';

function Mensaje({ titulo, detalle, onReintentar }: { titulo: string; detalle: string; onReintentar?: () => void }) {
  return (
    <div role="status" className="py-6 text-center">
      <p className="text-sm font-medium">{titulo}</p>
      <p className="mt-1 text-xs text-w-texto2">{detalle}</p>
      {onReintentar && <button type="button" onClick={onReintentar} className="mt-3 rounded-lg bg-w-acento px-3 py-1.5 text-sm font-medium text-w-sobre-acento focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento">Reintentar</button>}
    </div>
  );
}

/**
 * "Tendencia del saldo" del Inicio (INI-21): saldo total en USD de los últimos 30 días de las cuentas propias (sin terceros),
 * con la variación contra el período anterior. Respeta la selección global de cuentas y "Ocultar cantidades". Solo lectura.
 */
function TendenciaSaldoInicio({ idsSeleccionados, version, ocultar }: Props) {
  const { hoy, hoyIso } = useHoyNegocio();
  const rango = useMemo(() => rangoTendencia(hoy), [hoy]);
  const filtro = useMemo(() => ({ ...rango, bancas: idsSeleccionados }), [rango, idsSeleccionados]);
  const { datos, cargando, error, recargar } = useSaldoHistorico(filtro, version);
  const puntos = useMemo(() => puntosDeTotal(datos), [datos]);
  const estado = estadoGrafica({ cargando, error, puntos });
  const ultimo = puntos[puntos.length - 1];
  const variacion = variacionVista(datos?.total.variacion);
  const banderas = banderasSaldo(datos);
  const tasas = datos ? avisosDeTasa({ cuentas: datos.cuentas, total: datos.total, tasasNoDisponibles: banderas.tasasNoDisponibles }, puntos) : null;
  const avisoCuadre = avisoDiferencia(datos?.cuentas ?? [], banderas.ocultaMovimientos);

  return (
    <section aria-label="Tendencia del saldo" className={TARJETA}>
      <div className="mb-2 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-bold">Tendencia del saldo</h2>
          <p className="text-xs uppercase tracking-wide text-w-texto2">{tituloPeriodo('30D')} · cuentas propias</p>
        </div>
        {estado === 'listo' && (
          <p className="shrink-0 text-right text-xs text-w-texto2">
            vs período anterior<br />
            <span className="text-sm" title={variacion.motivo ?? undefined}><Variacion pct={variacion.pct} sentido="ingreso" /></span>
          </p>
        )}
      </div>
      {estado === 'cargando' && <div aria-busy="true" aria-label="Cargando la tendencia del saldo" className="h-44 animate-pulse rounded-xl bg-w-grupo" />}
      {estado === 'error' && <Mensaje titulo="No se pudo cargar la tendencia del saldo" detalle="Revisa tu conexión e inténtalo de nuevo." onReintentar={recargar} />}
      {estado === 'vacio' && <Mensaje titulo="Aún no hay saldo que graficar" detalle="Cuando haya movimientos en estas cuentas, verás aquí cómo cambió el saldo." />}
      {estado === 'listo' && (
        <>
          <p className="mb-2 text-2xl font-bold tabular-nums">
            {textoMontoGrafica(ultimo?.valor ?? null, 'USD', ocultar)}
            {tasas?.parcial && <span className="ml-2 align-middle text-xs font-medium text-w-negativo">total parcial</span>}
          </p>
          {tasas?.parcial && tasas.avisos[0] && <p role="alert" className="mb-2 rounded-lg border border-w-negativo px-3 py-2 text-xs font-medium text-w-negativo">{tasas.avisos[0]}</p>}
          <GraficaSaldo puntos={puntos} hoyIso={hoyIso} moneda="USD" ocultar={ocultar} etiquetaAria="Saldo total en dólares de los últimos 30 días" />
          <p className="mt-2 text-xs text-w-texto2">Las cuentas en Bs se convierten con la tasa de cada día. No incluye terceros.</p>
          {(tasas?.parcial ? tasas.avisos.slice(1) : tasas?.avisos ?? []).map(a => <p key={a} className="mt-1 text-xs text-w-texto2">{a}</p>)}
          {avisoCuadre && <p className="mt-1 text-xs text-w-texto2">{avisoCuadre}</p>}
        </>
      )}
    </section>
  );
}

export default TendenciaSaldoInicio;
