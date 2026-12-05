import { useMemo } from 'react';
import type { Banca } from '@shared/types/index.js';
import { Variacion } from '../estadisticas/elementos';
import { tituloPeriodo } from '../wallet-periodos';
import { useHoyNegocio } from '../useHoyNegocio';
import { avisoDeUmbral } from '../wallet-tipos-cuenta';
import GraficaSaldo from './GraficaSaldo';
import {
  avisoDiferencia, banderasSaldo, cuentaDeSaldoHistorico, estadoGrafica, puntosDeCuenta, rangoTendencia, umbralMinimoGrafica, variacionVista,
} from './saldo-grafica-logica';
import { useSaldoHistorico } from './useSaldoHistorico';

interface Props {
  banca: Banca;
  ocultar: boolean;
  /** Sube cuando se edita o anula un registro de la cuenta. */
  version?: number;
}

/** Aviso de saldo fuera del mínimo o máximo (CTA-17): solo en pantalla, sin notificaciones. Sin umbrales o archivada: nada. */
export function AvisoUmbralCuenta({ banca }: { banca: Banca }) {
  const aviso = avisoDeUmbral(banca);
  if (!aviso) return null;
  return (
    <p role="status" className="mt-3 rounded-lg border border-w-negativo px-3 py-2 text-sm font-medium text-w-negativo">
      {aviso.texto}
    </p>
  );
}

/**
 * Gráfico de los últimos 30 días de UNA cuenta, en su moneda nativa (CTA-13), con la línea roja de su saldo mínimo (CTA-14) y la
 * variación contra los 30 días anteriores (CTA-12). Si la base aún no tiene las columnas de umbral, no hay línea ni aviso. Solo lectura.
 */
function SaldoCuentaDetalle({ banca, ocultar, version = 0 }: Props) {
  const { hoy, hoyIso } = useHoyNegocio();
  const rango = useMemo(() => rangoTendencia(hoy), [hoy]);
  const filtro = useMemo(() => ({ ...rango, bancas: [banca.id], incluirArchivadas: banca.archivada }), [rango, banca.id, banca.archivada]);
  const { datos, cargando, error, recargar } = useSaldoHistorico(filtro, version);
  const cuenta = cuentaDeSaldoHistorico(datos, banca.id);
  const puntos = useMemo(() => puntosDeCuenta(cuenta), [cuenta]);
  const estado = estadoGrafica({ cargando, error, puntos });
  const variacion = variacionVista(cuenta?.variacion);
  const banderas = banderasSaldo(datos);
  const aviso = avisoDiferencia(cuenta ? [cuenta] : [], banderas.ocultaMovimientos);

  return (
    <div className="mt-4 border-t border-w-borde pt-3">
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="text-xs font-medium uppercase tracking-wide text-w-texto2">{tituloPeriodo('30D')}</p>
        {estado === 'listo' && (
          <p className="text-xs text-w-texto2">vs 30 días anteriores <span className="ml-1 text-sm" title={variacion.motivo ?? undefined}><Variacion pct={variacion.pct} sentido="ingreso" /></span></p>
        )}
      </div>
      {estado === 'cargando' && <div aria-busy="true" aria-label="Cargando el gráfico del saldo" className="h-40 animate-pulse rounded-xl bg-w-grupo" />}
      {estado === 'error' && (
        <div role="status" className="py-4 text-center">
          <p className="text-sm font-medium">No se pudo cargar el gráfico del saldo</p>
          <button type="button" onClick={recargar} className="mt-2 rounded-lg bg-w-acento px-3 py-1.5 text-sm font-medium text-w-sobre-acento focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento">Reintentar</button>
        </div>
      )}
      {estado === 'vacio' && <p role="status" className="py-4 text-center text-sm text-w-texto2">Esta cuenta aún no tiene movimientos que graficar.</p>}
      {estado === 'listo' && (
        <>
          <GraficaSaldo puntos={puntos} hoyIso={hoyIso} moneda={banca.moneda} ocultar={ocultar} minimo={umbralMinimoGrafica(banca)} etiquetaAria={`Saldo de ${banca.nombre} en los últimos 30 días`} />
          {aviso && <p className="mt-1 text-xs text-w-texto2">{aviso}</p>}
        </>
      )}
    </div>
  );
}

export default SaldoCuentaDetalle;
