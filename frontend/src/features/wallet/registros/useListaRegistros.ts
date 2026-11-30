import { useMemo } from 'react';
import type { CategoriaWallet, Movimiento } from '@shared/types/index.js';
import type { NombreContraparte } from '../../../lib/cochinito-kpis';
import type { Granularidad } from '../wallet-periodos';
import { construirIndiceBusqueda } from './registros-busqueda';
import {
  ausenciaConocida, filtroPersonasDe, hayFiltroPersonas, pasaFiltroPersonas, textoPersonas, type MapaAsignaciones,
} from '../etiquetas/etiquetas-logica';
import { filtrarFilasPorMoneda, filtrarRegistros, type FiltroMoneda, type FiltrosRegistros } from './registros-filtros';
import { agruparRegistros } from './registros-grupos';
import { expandirPatas, flujoNetoUsdFilas, idsNavegacionDeFilas, ordenarEntrantePrimero } from './registros-patas';
import type { GrupoConFilas } from './SemanaRegistros';

/** Lo que la lista necesita además de los filtros: nombres, monedas, cómo agrupar y qué moneda mostrar. */
export interface ContextoLista {
  nombreContraparte: NombreContraparte;
  monedasCuentas: ReadonlyMap<string, string>;
  nombresCuentas: ReadonlyMap<string, string>;
  indiceCategorias: ReadonlyMap<string, CategoriaWallet>;
  granularidad: Granularidad;
  /** "AAAA-MM-DD" de hoy: para los encabezados "HOY" / "AYER". */
  hoy: string;
  moneda?: FiltroMoneda;
  /** "Ocultar cantidades" activo: la búsqueda no indexa los montos. */
  ocultarCantidades?: boolean;
  /** Etiquetas por persona (si están disponibles): la búsqueda encuentra por nombre y el filtro "Personas" se aplica. */
  personas?: { mapa: MapaAsignaciones; completo: boolean; valores: readonly string[] };
}

/** Lista de Registros ya filtrada, agrupada (día, semana o mes) y expandida en filas (transferencias en dos patas, la
 *  entrante primero), con su ∑ y los ids para anterior/siguiente. Cada paso va memoizado: teclear en el buscador solo
 *  recalcula lo que depende del texto, y el texto buscable de cada movimiento se arma una vez por carga de datos. */
export function useListaRegistros(movimientos: readonly Movimiento[], filtros: Omit<FiltrosRegistros, 'textoExtra'>, ctx: ContextoLista) {
  const { q, desde, hasta, tipo, subtipo, cuentas, incluirAnulados, categorias, categoria, subcategoria, cats, rapido, transf } = filtros;
  const { nombreContraparte, monedasCuentas, nombresCuentas, indiceCategorias, granularidad, hoy, moneda, ocultarCantidades = false, personas } = ctx;
  const mapaPersonas = personas?.mapa;
  const completoPersonas = personas?.completo ?? false;
  const valoresPersonas = personas?.valores;
  const predicadoPersonas = useMemo(() => {
    const filtro = filtroPersonasDe(valoresPersonas ?? []);
    if (!mapaPersonas || !hayFiltroPersonas(filtro)) return undefined;
    return (m: Movimiento): boolean => pasaFiltroPersonas(mapaPersonas.get(m.id), filtro, ausenciaConocida(m.tipo, completoPersonas));
  }, [mapaPersonas, completoPersonas, valoresPersonas]);
  const indiceBusqueda = useMemo(
    () => construirIndiceBusqueda(movimientos, nombresCuentas, indiceCategorias, ocultarCantidades, mapaPersonas ? m => textoPersonas(mapaPersonas.get(m.id)) : undefined),
    [movimientos, nombresCuentas, indiceCategorias, ocultarCantidades, mapaPersonas],
  );
  const filtrados = useMemo(() => {
    const textoExtra = (m: Movimiento): string => indiceBusqueda.get(m.id) ?? '';
    return filtrarRegistros(
      movimientos,
      { q, desde, hasta, tipo, subtipo, cuentas, incluirAnulados, categorias, categoria, subcategoria, cats, rapido, transf, textoExtra, personas: predicadoPersonas },
      nombreContraparte,
    );
  }, [movimientos, indiceBusqueda, predicadoPersonas, q, desde, hasta, tipo, subtipo, cuentas, incluirAnulados, categorias, categoria, subcategoria, cats, rapido, transf, nombreContraparte]);
  const conFiltroCuentas = cuentas.length > 0;
  const grupos = useMemo<GrupoConFilas[]>(
    () => agruparRegistros(filtrados, granularidad, hoy).flatMap(g => {
      const filas = filtrarFilasPorMoneda(ordenarEntrantePrimero(expandirPatas(g.movimientos, monedasCuentas, cuentas)), moneda);
      return filas.length === 0 ? [] : [{ clave: g.clave, etiqueta: g.etiqueta, detalle: g.detalle, filas, flujo: flujoNetoUsdFilas(filas, conFiltroCuentas) }];
    }),
    [filtrados, granularidad, hoy, monedasCuentas, cuentas, conFiltroCuentas, moneda],
  );
  const flujoTotal = useMemo(() => flujoNetoUsdFilas(grupos.flatMap(g => g.filas), conFiltroCuentas), [grupos, conFiltroCuentas]);
  const idsNavegacion = useMemo(() => idsNavegacionDeFilas(grupos.flatMap(g => g.filas)), [grupos]);
  return { filtrados, grupos, flujoTotal, idsNavegacion, conFiltroCuentas };
}
