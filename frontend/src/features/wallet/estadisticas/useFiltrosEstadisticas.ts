import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Banca } from '@shared/types/index.js';
import { cuentasEfectivas, repartirEleccionCuentas } from '../registros/registros-seleccion';
import { paramsDeSeleccion, resolverSeleccionPeriodo, type ClavePeriodo, type SeleccionPeriodo, type UnidadCalendario } from '../wallet-periodos';
import { idsSeleccionables, useSeleccionCuentas } from '../wallet-prefs';
import { rapidoDesdeTexto, type FiltroRapidoEst } from './estadisticas-filtros';
import { seleccionEstadisticas } from './estadisticas-periodo';

type Cambios = Readonly<Record<string, string | undefined>>;

/** Escribe `cambios` en la URL (undefined = quitar el parámetro) sin apilar historial. */
function aplicarCambios(previos: URLSearchParams, cambios: Cambios): URLSearchParams {
  const nuevos = new URLSearchParams(previos);
  for (const [clave, valor] of Object.entries(cambios)) {
    if (valor === undefined || valor === '') nuevos.delete(clave); else nuevos.set(clave, valor);
  }
  return nuevos;
}

/**
 * Hoja de Estadísticas (EST-03, EST-04, EST-05): período, cuentas y filtro rápido, comunes a TODAS las pestañas.
 * - Período: `?p=`, `?cal=&off=` o `?desde=&hasta=` (los mismos parámetros que Registros; el período es independiente del de Registros).
 * - Cuentas: `?banca=` (ids separados por coma) manda sobre la selección global de la Wallet (D-04), igual que en Registros;
 *   sin ninguno rige la selección global y sin esa, todas. Elegir cuentas en el filtro escribe la selección global y quita `?banca=`
 *   (una cuenta archivada solo viaja por la URL: la selección global no admite archivadas).
 * - Filtro rápido: `?rapido=`.
 * `cuentas` son las cuentas cargadas (activas y archivadas); `cuentasCargando` evita depurar la selección guardada con una lista vacía.
 */
export function useFiltrosEstadisticas(hoy: Date, cuentas: readonly Banca[], cuentasCargando: boolean) {
  const [params, setParams] = useSearchParams();
  const { seleccionadas, establecer } = useSeleccionCuentas();
  const p = params.get('p') ?? undefined;
  const desde = params.get('desde') ?? undefined;
  const hasta = params.get('hasta') ?? undefined;
  const cal = params.get('cal') ?? undefined;
  const off = params.get('off') ?? undefined;
  const banca = params.get('banca') ?? undefined;
  const rapido: FiltroRapidoEst | undefined = rapidoDesdeTexto(params.get('rapido'));

  const cambiar = useCallback((cambios: Cambios) => setParams(previos => aplicarCambios(previos, cambios), { replace: true }), [setParams]);
  const seleccion = useMemo<SeleccionPeriodo>(() => seleccionEstadisticas({ p, desde, hasta, cal, off }), [p, desde, hasta, cal, off]);
  const rango = useMemo(() => resolverSeleccionPeriodo(seleccion, hoy).rango, [seleccion, hoy]);
  const idsDisponibles = useMemo(() => (cuentasCargando ? undefined : idsSeleccionables(cuentas)), [cuentasCargando, cuentas]);
  const efectivas = useMemo(() => cuentasEfectivas(banca, [...seleccionadas], idsDisponibles), [banca, seleccionadas, idsDisponibles]);

  const elegirSeleccion = useCallback((sel: SeleccionPeriodo) => cambiar({ ...paramsDeSeleccion(sel) }), [cambiar]);
  const elegirRapido = useCallback((clave: ClavePeriodo) => elegirSeleccion({ tipo: 'rapido', clave }), [elegirSeleccion]);
  const elegirCalendario = useCallback((unidad: UnidadCalendario, desplazamiento: number) => elegirSeleccion({ tipo: 'calendario', unidad, desplazamiento }), [elegirSeleccion]);
  const elegirRango = useCallback((r: { desde?: string; hasta?: string }) => {
    // Solo un rango completo y ordenado se guarda: la URL nunca queda con un solo extremo.
    const sel = seleccionEstadisticas({ desde: r.desde, hasta: r.hasta });
    if (sel.tipo === 'personalizado') elegirSeleccion(sel);
  }, [elegirSeleccion]);
  const elegirCuentas = useCallback((ids: readonly string[]) => {
    const r = repartirEleccionCuentas(ids, idsDisponibles, efectivas.origen);
    if (r.global) establecer(r.global);
    if (r.banca !== banca) cambiar({ banca: r.banca });
  }, [establecer, cambiar, banca, idsDisponibles, efectivas.origen]);
  const elegirFiltro = useCallback((valor: FiltroRapidoEst | undefined) => cambiar({ rapido: valor }), [cambiar]);

  return {
    seleccion, rango, cuentas: efectivas.ids, origenCuentas: efectivas.origen, rapido,
    elegirRapido, elegirCalendario, elegirRango, elegirCuentas, elegirFiltro,
    /** Parámetro `?banca=` presente: sus cuentas viajan a Registros porque la selección global no las incluye. */
    cuentasEnUrl: efectivas.origen === 'url' ? efectivas.ids : undefined,
  };
}
