import { Suspense, lazy, useCallback, useMemo, useRef, type ReactNode, type TouchEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useHoyNegocio } from '../useHoyNegocio';
import { useCategorias } from '../../cochinito/categorias/useCategorias';
import { useTasasUsd } from '../../cochinito/useTasasUsd';
import { PildoraSeleccion } from '../InicioPartes';
import { useCuentasWallet } from '../useCuentasWallet';
import { paramsDeSeleccion } from '../wallet-periodos';
import { useSeleccionCuentas, useWalletPrefs } from '../wallet-prefs';
import { CompartirContext, type DatosCompartir } from './compartir-contexto';
import { rotuloPeriodo } from './estadisticas-compartir';
import { SELECTOR_SIN_DESLIZAR, pestanaPorDeslizamiento } from './estadisticas-deslizar';
import { etiquetaFiltroRapido, filtrarMovimientosEstadisticas, movimientosParaHistorial, rapidoParaRegistros } from './estadisticas-filtros';
import { TABS, idPanel, idTab, tabDesdeTexto, usaCategorias, usaMovimientos, usaTasas, type ClaveTab } from './estadisticas-tabs';
import AvisoDatosGuardados from './AvisoDatosGuardados';
import HojaEstadisticas from './HojaEstadisticas';
import PestanasEstadisticas from './PestanasEstadisticas';
import { useContextoEstadisticas } from './useContextoEstadisticas';
import { useMovimientosWallet, usePedidoPersistente } from './useDatosEstadisticas';
import { useFiltrosEstadisticas } from './useFiltrosEstadisticas';

const TabSaldo = lazy(() => import('./TabSaldo'));
const TabFlujo = lazy(() => import('./TabFlujo'));
const TabGastos = lazy(() => import('./TabGastos'));
const TabInformes = lazy(() => import('./TabInformes'));
const TabActivos = lazy(() => import('./TabActivos'));

const TAB_COMPONENTE: Readonly<Record<ClaveTab, typeof TabSaldo>> = {
  saldo: TabSaldo, flujo: TabFlujo, gastos: TabGastos, informes: TabInformes, activos: TabActivos,
};
const CLAVES_TABS: readonly ClaveTab[] = TABS.map(t => t.clave);

function Esqueleto() {
  return (
    <div aria-busy="true" aria-label="Cargando estadísticas" className="space-y-4">
      <div className="h-40 animate-pulse rounded-2xl bg-w-tarjeta" />
      <div className="h-56 animate-pulse rounded-2xl bg-w-tarjeta" />
    </div>
  );
}

function ErrorCarga({ onReintentar }: { onReintentar: () => void }) {
  return (
    <div role="alert" className="rounded-2xl bg-w-tarjeta p-8 text-center">
      <p className="text-lg font-medium">No se pudieron cargar los datos</p>
      <p className="mt-1 text-sm text-w-texto2">Revisa tu conexión e inténtalo de nuevo. Esto no significa que no haya movimientos.</p>
      <button type="button" onClick={onReintentar} className="mt-4 rounded-lg bg-w-acento px-4 py-2 text-sm font-medium text-w-sobre-acento focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento focus-visible:ring-offset-2 focus-visible:ring-offset-w-tarjeta">
        Reintentar
      </button>
    </div>
  );
}

interface PropsPanel {
  tab: ClaveTab;
  onDeslizar: (destino: ClaveTab) => void;
  children: ReactNode;
}

/** Panel de la pestaña. Deslizar horizontalmente sobre el contenido cambia de pestaña (EST-30); un gesto que empieza sobre
 *  una gráfica, un campo o algo marcado con `data-no-deslizar` no cuenta (esos gestos son de su propio control). */
function Panel({ tab, onDeslizar, children }: PropsPanel) {
  const inicio = useRef<{ x: number; y: number } | null>(null);
  const alEmpezar = (e: TouchEvent<HTMLDivElement>): void => {
    const toque = e.touches[0];
    const bloqueado = e.touches.length !== 1 || (e.target instanceof Element && e.target.closest(SELECTOR_SIN_DESLIZAR) !== null);
    inicio.current = bloqueado || !toque ? null : { x: toque.clientX, y: toque.clientY };
  };
  const alTerminar = (e: TouchEvent<HTMLDivElement>): void => {
    const desde = inicio.current;
    const toque = e.changedTouches[0];
    inicio.current = null;
    if (!desde || !toque) return;
    const destino = pestanaPorDeslizamiento(CLAVES_TABS, tab, toque.clientX - desde.x, toque.clientY - desde.y);
    if (destino) onDeslizar(destino);
  };
  return (
    <div
      role="tabpanel" id={idPanel(tab)} aria-labelledby={idTab(tab)} tabIndex={0}
      onTouchStart={alEmpezar} onTouchEnd={alTerminar} onTouchCancel={() => { inicio.current = null; }}
      className="mt-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento"
    >
      {children}
    </div>
  );
}

/** Aviso de las pestañas de saldos: las listas son los saldos de hoy; el período solo cambia la tendencia y las variaciones; el
 *  filtro rápido no cambia saldos; las cuentas elegidas sí. */
function NotaSaldos({ filtro }: { filtro: string | null }) {
  return (
    <p className="mb-4 rounded-lg border border-w-borde bg-w-grupo px-3 py-2 text-xs text-w-texto2">
      Los saldos por cuenta son los de hoy. El período cambia la tendencia y las variaciones{filtro ? `; el filtro «${filtro}» no cambia los saldos` : ''}. Las cuentas elegidas sí filtran todo.
    </p>
  );
}

/** Estadísticas de la Wallet nueva: saldo, flujo de caja, gastos, informes y activos. Pestaña en `?t=`; la hoja de período,
 *  cuentas y filtro (`?p=`, `?cal=&off=`, `?desde=&hasta=`, `?banca=`, `?rapido=`) vale para todas las pestañas. */
function WalletEstadisticasPage() {
  const [params, setParams] = useSearchParams();
  const tab = tabDesdeTexto(params.get('t'));
  const { ocultarCantidades } = useWalletPrefs();
  const seleccionGlobal = useSeleccionCuentas();
  // Con archivadas: para nombrar movimientos de cuentas archivadas. Los saldos y activos solo usan las no archivadas.
  const cuentas = useCuentasWallet(true);
  const movs = useMovimientosWallet(usaMovimientos(tab));
  const categorias = useCategorias(usePedidoPersistente(usaCategorias(tab)));
  const tasas = useTasasUsd(usePedidoPersistente(usaTasas(tab)));
  const { hoy } = useHoyNegocio();
  const f = useFiltrosEstadisticas(hoy, cuentas.cuentas, cuentas.cargando);

  const cambiarTab = useCallback((clave: ClaveTab) => {
    setParams(previos => {
      const nuevos = new URLSearchParams(previos);
      if (clave === 'saldo') nuevos.delete('t'); else nuevos.set('t', clave);
      return nuevos;
    }, { replace: true });
  }, [setParams]);

  const movimientos = useMemo(() => filtrarMovimientosEstadisticas(movs.movimientos, { cuentas: f.cuentas, rapido: f.rapido }), [movs.movimientos, f.cuentas, f.rapido]);
  const historial = useMemo(() => movimientosParaHistorial(movs.movimientos, f.cuentas), [movs.movimientos, f.cuentas]);
  const enlaceExtra = useMemo(() => ({ cuentas: f.cuentasEnUrl, rapido: rapidoParaRegistros(f.rapido) }), [f.cuentasEnUrl, f.rapido]);
  const ctx = useContextoEstadisticas({
    periodo: '30D', seleccion: f.seleccion, hoy, movimientos, historial, cuentas: cuentas.cuentas, idsCuentas: f.cuentas, enlaceExtra,
    indiceCategorias: categorias.indice, errorCategorias: categorias.error,
    tasaBinance: tasas.tasas.binance?.tasa ?? null, cargandoTasas: tasas.cargando, ocultarCantidades,
    usarCriterioFlujoWallet: true,
  });

  // La huella reinicia el botón de compartir: cualquier cosa que cambie lo que se ve (período, cuentas, filtro, ocultar) la cambia.
  const huella = `${JSON.stringify(paramsDeSeleccion(f.seleccion))}|${ctx.hoy}|${f.cuentas.join(',')}|${f.rapido ?? ''}|${ocultarCantidades ? 'oculto' : 'visible'}`;
  const datosCompartir = useMemo<DatosCompartir>(() => ({ rotuloPeriodo: rotuloPeriodo(ctx.tituloPeriodo, ctx.rango), huella }), [ctx.tituloPeriodo, ctx.rango, huella]);
  const conMovimientos = usaMovimientos(tab);
  // Las cuentas también hacen falta con movimientos: sin ellas todo saldría como "Cuenta archivada u oculta".
  const hayError = cuentas.error || (conMovimientos && movs.error);
  const cargando = cuentas.cargando || (conMovimientos && movs.cargando) || (usaCategorias(tab) && categorias.cargando);
  const Contenido = TAB_COMPONENTE[tab];
  const reintentar = (): void => { cuentas.recargar(); if (conMovimientos) movs.recargar(); };
  // Elegibles en el filtro: las activas y, si la URL las eligió, también las archivadas.
  const elegibles = useMemo(() => cuentas.cuentas.filter(b => !b.archivada || f.cuentas.includes(b.id)), [cuentas.cuentas, f.cuentas]);

  return (
    <div>
      <HojaEstadisticas
        seleccion={f.seleccion} rango={f.rango} cuentas={elegibles} cuentasElegidas={f.cuentas} rapido={f.rapido}
        onElegirRapido={f.elegirRapido} onElegirRango={f.elegirRango} onElegirCalendario={f.elegirCalendario}
        onElegirCuentas={f.elegirCuentas} onElegirFiltro={f.elegirFiltro}
      />
      <PestanasEstadisticas activa={tab} onCambiar={cambiarTab} />
      <Panel tab={tab} onDeslizar={cambiarTab}>
        {hayError ? <ErrorCarga onReintentar={reintentar} /> : cargando ? <Esqueleto /> : (
          <CompartirContext.Provider value={datosCompartir}>
            {!conMovimientos && <NotaSaldos filtro={f.rapido ? etiquetaFiltroRapido(f.rapido) : null} />}
            {conMovimientos && <AvisoDatosGuardados onReintentar={movs.recargar} />}
            <Suspense fallback={<Esqueleto />}><Contenido ctx={ctx} /></Suspense>
          </CompartirContext.Provider>
        )}
      </Panel>
      {f.origenCuentas === 'global' && <PildoraSeleccion cantidad={f.cuentas.length} onQuitar={seleccionGlobal.limpiar} />}
    </div>
  );
}

export default WalletEstadisticasPage;
