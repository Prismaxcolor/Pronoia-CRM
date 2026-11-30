import { useCallback, useMemo, useState } from 'react';
import type { CategoriaWallet } from '@shared/types/index.js';
import { useFiltrosUrl } from '../../../components/ui';
import {
  granularidadDeSeleccion, paramsDeSeleccion, resolverSeleccionPeriodo, seleccionDePeriodo,
  type ClavePeriodoRegistros, type SeleccionPeriodo, type UnidadCalendario,
} from '../wallet-periodos';
import { useSeleccionCuentas } from '../wallet-prefs';
import {
  ESQUEMA_REGISTROS, categoriaUrlDesconocida, contarFiltrosAvanzados, eleccionCategoriaDeUrl, parsearIds,
  type FiltroMoneda, type FiltroRapido, type FiltroTransferencias,
} from './registros-filtros';
import { cuentasEfectivas, repartirEleccionCuentas } from './registros-seleccion';
import { idsDeEleccionUnica } from './registros-categorias-filtro';
import { periodoRecordado, recordarPeriodo, urlTienePeriodo } from './registros-periodo-memoria';
import type { CambiosFiltros, ValoresAvanzados } from './FiltrosAvanzadosDialogo';

const str = (v: string | boolean | undefined): string | undefined => (typeof v === 'string' ? v : undefined);

export type CambiosAvanzados = CambiosFiltros;

/** Todos los filtros de Registros leídos de (y escritos en) la URL: período (rápido, calendario o rango), cuentas, tipo,
 *  categorías, filtro rápido, transferencias, moneda, pago/adelanto y anulados.
 *  Cuentas (REG-29): el parámetro `?banca=` manda; sin él rige la selección global de la Wallet. Elegir cuentas en el
 *  filtro escribe la selección global y quita el parámetro (una sola fuente, sin sincronizar efectos URL↔estado).
 *  `idsDisponibles`: cuentas NO archivadas (la selección global solo admite esas; depuran lo guardado); undefined mientras no
 *  se conocen. Elegir una archivada en el filtro va solo al parámetro `?banca=` y no toca la selección global. */
export function useFiltrosRegistros(categorias: readonly CategoriaWallet[], hoy: Date, idsDisponibles?: readonly string[]) {
  const { filtros, cambiar } = useFiltrosUrl(ESQUEMA_REGISTROS);
  const { seleccionadas, establecer } = useSeleccionCuentas();
  const [recordado] = useState(periodoRecordado);
  const p = str(filtros.p);
  const desde = str(filtros.desde);
  const hasta = str(filtros.hasta);
  const cal = str(filtros.cal);
  const off = str(filtros.off);
  const seleccion = useMemo<SeleccionPeriodo>(
    () => (!urlTienePeriodo({ p, desde, hasta, cal }) && recordado ? recordado : seleccionDePeriodo({ p, desde, hasta, cal, off })),
    [p, desde, hasta, cal, off, recordado],
  );
  const { rango, titulo } = useMemo(() => resolverSeleccionPeriodo(seleccion, hoy), [seleccion, hoy]);
  const granularidad = granularidadDeSeleccion(seleccion);
  const banca = str(filtros.banca);
  const efectivas = useMemo(
    () => cuentasEfectivas(banca, [...seleccionadas], idsDisponibles),
    [banca, seleccionadas, idsDisponibles],
  );
  const cuentas = efectivas.ids;
  const origenCuentas = efectivas.origen;
  const cat = str(filtros.cat);
  const categoriaUrl = str(filtros.categoria);
  const subcategoriaUrl = str(filtros.subcategoria);
  const catsUrl = str(filtros.cats);
  const personasUrl = str(filtros.personas);
  const personas = useMemo(() => parsearIds(personasUrl), [personasUrl]);
  const eleccion = useMemo(
    () => eleccionCategoriaDeUrl({ cat, categoria: categoriaUrl, subcategoria: subcategoriaUrl }, categorias),
    [cat, categoriaUrl, subcategoriaUrl, categorias],
  );
  // Solo es fiable con las categorías ya cargadas: quien lo usa espera a que terminen de cargar.
  const catDesconocida = useMemo(
    () => categoriaUrlDesconocida({ cat, categoria: categoriaUrl, subcategoria: subcategoriaUrl }, categorias),
    [cat, categoriaUrl, subcategoriaUrl, categorias],
  );
  // Selección múltiple: la de `cats` si existe; si no, la elección única (enlaces de Estadísticas) expresada como lista.
  const cats = useMemo(() => parsearIds(catsUrl), [catsUrl]);
  const catsParaArbol = useMemo(() => (cats.length > 0 ? cats : idsDeEleccionUnica(eleccion, categorias)), [cats, eleccion, categorias]);
  const tipo = str(filtros.tipo);
  const subtipo = str(filtros.subtipo);
  const rapido = str(filtros.rapido) as FiltroRapido | undefined;
  const transf = str(filtros.transf) as FiltroTransferencias | undefined;
  const moneda = str(filtros.moneda) as FiltroMoneda | undefined;
  const incluirAnulados = filtros.sinanulados !== true;

  const elegirSeleccion = useCallback((sel: SeleccionPeriodo) => {
    recordarPeriodo(sel);
    cambiar(paramsDeSeleccion(sel));
  }, [cambiar]);
  const elegirRapido = useCallback((clave: ClavePeriodoRegistros) => elegirSeleccion({ tipo: 'rapido', clave }), [elegirSeleccion]);
  const elegirRango = useCallback((r: { desde?: string; hasta?: string }) => {
    // Solo un rango completo y ordenado se guarda: al borrar o invertir una fecha se ignora el cambio (la URL nunca queda con un solo extremo).
    const sel = seleccionDePeriodo({ desde: r.desde, hasta: r.hasta });
    if (sel.tipo === 'personalizado') elegirSeleccion(sel);
  }, [elegirSeleccion]);
  const elegirCalendario = useCallback((unidad: UnidadCalendario, desplazamiento: number) => {
    elegirSeleccion({ tipo: 'calendario', unidad, desplazamiento });
  }, [elegirSeleccion]);
  const elegirCuentas = useCallback((ids: readonly string[]) => {
    const r = repartirEleccionCuentas(ids, idsDisponibles, origenCuentas);
    if (r.global) establecer(r.global);
    if (r.banca !== banca) cambiar({ banca: r.banca });
  }, [establecer, cambiar, banca, idsDisponibles, origenCuentas]);
  // "Limpiar filtros": quita solo el parámetro `?banca=`; la selección global de la Wallet se quita con su propia píldora.
  const quitarCuentasUrl = useCallback(() => { if (banca !== undefined) cambiar({ banca: undefined }); }, [cambiar, banca]);

  // Cualquier cambio de categoría escribe `cats` y borra las demás formas (categoria, subcategoria, cat) para que la
  // elección explícita no se pierda ni se contradiga.
  const cambiarAvanzados = useCallback((c: CambiosAvanzados) => {
    const { categoria, subcategoria, cats: nuevas, ...resto } = c;
    const tocaCategoria = 'categoria' in c || 'subcategoria' in c || 'cats' in c;
    cambiar({
      ...resto,
      ...(tocaCategoria ? {
        categoria: 'cats' in c ? undefined : 'categoria' in c ? categoria : eleccion.categoria,
        subcategoria: 'cats' in c ? undefined : 'subcategoria' in c ? subcategoria : eleccion.subcategoria,
        cats: 'cats' in c ? nuevas : undefined,
        cat: undefined,
      } : {}),
    });
  }, [cambiar, eleccion]);

  const limpiarAvanzados = useCallback(() => {
    cambiar({
      tipo: undefined, subtipo: undefined, categoria: undefined, subcategoria: undefined, cats: undefined, cat: undefined,
      rapido: undefined, transf: undefined, moneda: undefined, sinanulados: undefined, personas: undefined,
    });
  }, [cambiar]);

  const valoresAvanzados: ValoresAvanzados = {
    tipo, subtipo, categoria: eleccion.categoria, subcategoria: eleccion.subcategoria, incluirAnulados,
    cats: catsParaArbol, rapido, transf, moneda, personas,
  };
  const avanzadosActivos = contarFiltrosAvanzados(filtros);

  return {
    seleccion, rango, titulo, granularidad, cuentas, origenCuentas, eleccion, cats, personas, tipo, subtipo, rapido, transf, moneda, incluirAnulados, cat, catDesconocida,
    valoresAvanzados, avanzadosActivos,
    elegirRapido, elegirRango, elegirCalendario, elegirCuentas, quitarCuentasUrl, cambiarAvanzados, limpiarAvanzados,
  };
}
