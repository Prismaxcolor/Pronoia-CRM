import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { Movimiento } from '@shared/types/index.js';
import { useAuth } from '../../../hooks/use-auth-context';
import { useToast } from '../../../hooks/use-toast-context';
import { useAntiguedad } from '../../../lib/offline/catalogos';
import CrearMovimientoModal from '../../cochinito/CrearMovimientoModal';
import { EspacioParaBotonFlotante } from '../../cochinito/formulario/BotonFlotanteNuevo';
import { useTasasUsd } from '../../cochinito/useTasasUsd';
import { useCategorias } from '../../cochinito/categorias/useCategorias';
import NuevoRegistroFlotante from '../NuevoRegistroFlotante';
import { bancaInicialDeSeleccion } from '../wallet-cuentas-logica';
import { useHoyNegocio } from '../useHoyNegocio';
import { idsSeleccionables, useSeleccionCuentas, useWalletPrefs } from '../wallet-prefs';
import { AvisoCategoriaDesconocida, AvisoDatosGuardados, AvisoRecargaFallida, BotonNuevoMovimiento, CLASE_BOTON_PRIMARIO, EstadoVacioRegistros } from './AvisosRegistros';
import CargaContinua from './CargaContinua';
import { useFilasVisibles } from './useFilasVisibles';
import FiltrosAvanzadosDialogo from './FiltrosAvanzadosDialogo';
import FranjaPeriodo from './FranjaPeriodo';
import { BuscadorRegistros, FiltroCuentas } from './FiltrosRegistros';
import { PildoraSeleccion } from '../InicioPartes';
import ModalesAccionesRegistro, { type AccionEnCurso } from './ModalesAccionesRegistro';
import PeriodoRegistros from './PeriodoRegistros';
import SemanaRegistros, { type ComunFilas } from './SemanaRegistros';
import { resolverSaldoGrupo, ultimoDiaDelGrupo } from './registros-saldo-grupo';
import { useSaldoGrupos } from './useSaldoGrupos';
import BarraSeleccionRegistros from './BarraSeleccionRegistros';
import { DialogoAnularMasivo, DialogoCategoriaMasiva, DialogoNotaMasiva } from './DialogosAccionesMasivas';
import { flujoNetoUsdFilas } from './registros-patas';
import { congelarMovimientos, evaluarSeleccion, idsUnicosDeFilas, mismosIds, seleccionarTodo, textoConteo } from './registros-seleccion-multiple';
import { useSeleccionMultiple } from './useSeleccionMultiple';
import type { ClaveAccion, ContextoAcciones } from './registros-acciones';
import { hayFiltrosActivos } from './registros-filtros';
import { cuentasComoFiltroPropio } from './registros-seleccion';
import { cantidadGruposVisibles } from './registros-grupos';
import { useFiltrosRegistros } from './useFiltrosRegistros';
import { useListaRegistros } from './useListaRegistros';
import { useRegistrosWallet } from './useRegistrosWallet';
import { useAsignacionesRegistros } from '../etiquetas/useAsignacionesRegistros';
import EnlaceSinIdentificar from '../etiquetas/EnlaceSinIdentificar';

const RUTA_REGISTROS = '/wallet/registros';
/** Clave con la que la lectura de movimientos registra la antigüedad de la copia guardada. */
const CLAVE_MOVIMIENTOS = '/api/cochinito/movimientos';

function Mensaje({ titulo, detalle, accion }: { titulo: string; detalle?: string; accion?: React.ReactNode }) {
  return (
    <div role="status" className="rounded-2xl bg-w-tarjeta p-8 text-center">
      <p className="text-lg font-medium">{titulo}</p>
      {detalle && <p className="mt-1 text-sm text-w-texto2">{detalle}</p>}
      {accion}
    </div>
  );
}

const CLASE_BOTON = `mt-4 ${CLASE_BOTON_PRIMARIO}`;

function PaginaRegistros() {
  const { ocultarCantidades } = useWalletPrefs();
  const { tienePermiso, usuario } = useAuth();
  const toast = useToast();
  const { search } = useLocation();
  const datos = useRegistrosWallet();
  const catWallet = useCategorias();
  const tasasUsd = useTasasUsd();
  const antiguedad = useAntiguedad(CLAVE_MOVIMIENTOS);
  const [busqueda, setBusqueda] = useState('');
  const q = useDeferredValue(busqueda);
  const [creando, setCreando] = useState(false);
  const [verFiltros, setVerFiltros] = useState(false);
  const [accion, setAccion] = useState<AccionEnCurso | null>(null);
  // Diálogo masivo abierto con la lista CONGELADA al abrirlo: el resumen y el envío usan esa copia, no la lista viva.
  const [dialogoMasivo, setDialogoMasivo] = useState<{ tipo: 'categoria' | 'nota' | 'anular'; movimientos: readonly Movimiento[]; tipoCategoria: 'ingreso' | 'egreso' | null } | null>(null);
  const { hoy, hoyIso } = useHoyNegocio();
  // La selección global solo admite cuentas NO archivadas: contra ellas se depura lo guardado.
  const idsDisponibles = useMemo(() => (datos.cargando ? undefined : idsSeleccionables(datos.bancas)), [datos.cargando, datos.bancas]);
  const f = useFiltrosRegistros(catWallet.categorias, hoy, idsDisponibles);
  const puedeCrear = tienePermiso('cochinito', 'crear');
  const seleccionGlobal = useSeleccionCuentas();

  // Etiquetas por persona: una petición por tanda de 200 movimientos del período. Si no están disponibles, Registros sigue igual.
  const personas = useAsignacionesRegistros(f.rango.desde, f.rango.hasta, f.cuentas, datos.movimientos, !datos.cargando);
  const contextoPersonas = useMemo(
    () => (personas.disponible ? { mapa: personas.mapa, completo: personas.completo, valores: f.personas } : undefined),
    [personas.disponible, personas.mapa, personas.completo, f.personas],
  );

  const lista = useListaRegistros(datos.movimientos, {
    q, desde: f.rango.desde, hasta: f.rango.hasta, tipo: f.tipo, subtipo: f.subtipo, cuentas: f.cuentas,
    incluirAnulados: f.incluirAnulados, categorias: catWallet.categorias, cats: f.cats, rapido: f.rapido, transf: f.transf, ...f.eleccion,
  }, {
    nombreContraparte: datos.nombreContraparte, monedasCuentas: datos.monedasCuentas, nombresCuentas: datos.nombresCuentas,
    indiceCategorias: catWallet.indice, granularidad: f.granularidad, hoy: hoyIso, moneda: f.moneda, ocultarCantidades,
    personas: contextoPersonas,
  });

  // "Saldo" de cada cabecera: una sola carga, independiente de la lista (si falla, las cabeceras quedan con el ∑).
  const indiceSaldo = useSaldoGrupos(useMemo(() => lista.grupos.map(g => g.clave), [lista.grupos]), f.granularidad, hoyIso, f.cuentas, datos.movimientos);
  const saldosGrupos = useMemo(() => new Map(lista.grupos.map(g => [
    g.clave, resolverSaldoGrupo(indiceSaldo, ultimoDiaDelGrupo(g.clave, f.granularidad, hoyIso), { cuentasIds: f.cuentas, ocultar: ocultarCantidades }),
  ])), [lista.grupos, indiceSaldo, f.granularidad, hoyIso, f.cuentas, ocultarCantidades]);

  const contextoAcciones = useMemo<ContextoAcciones>(() => ({
    puedeEditar: tienePermiso('cochinito', 'editar'),
    puedeVerMesa: tienePermiso('mesa_cambio', 'ver'),
    hayCategorias: catWallet.categorias.length > 0,
    cuentasNoEditables: new Set(datos.bancas.filter(b => b.puedeEditar === false).map(b => b.id)),
    cuentasVisibles: new Set(datos.bancas.map(b => b.id)),
  }), [tienePermiso, catWallet.categorias.length, datos.bancas]);
  // Selección múltiple (T9): por movimiento; una transferencia (dos filas) es un solo registro.
  const filasLista = useMemo(() => lista.grupos.flatMap(g => g.filas), [lista.grupos]);
  const idsVisibles = useMemo(() => new Set(idsUnicosDeFilas(filasLista)), [filasLista]);
  const multi = useSeleccionMultiple(idsVisibles);
  const movimientosElegidos = useMemo(() => {
    const vistos = new Set<string>();
    return filasLista.flatMap(fl => (multi.seleccion.has(fl.movimiento.id) && !vistos.has(fl.movimiento.id) ? (vistos.add(fl.movimiento.id), [fl.movimiento]) : []));
  }, [filasLista, multi.seleccion]);
  const evaluacion = useMemo(() => evaluarSeleccion(movimientosElegidos, contextoAcciones, usuario?.rol === 'superadmin'), [movimientosElegidos, contextoAcciones, usuario?.rol]);
  const flujoSeleccion = useMemo(
    () => (multi.activa ? flujoNetoUsdFilas(filasLista.filter(fl => multi.seleccion.has(fl.movimiento.id)), lista.conFiltroCuentas) : null),
    [multi.activa, multi.seleccion, filasLista, lista.conFiltroCuentas],
  );
  const abrirMasivo = (tipo: 'categoria' | 'nota' | 'anular') => setDialogoMasivo({
    tipo, movimientos: congelarMovimientos(evaluacion[tipo]), tipoCategoria: evaluacion.tipoCategoria === 'mixto' ? null : evaluacion.tipoCategoria,
  });
  const listaCambio = dialogoMasivo !== null && !mismosIds(dialogoMasivo.movimientos, evaluacion[dialogoMasivo.tipo]);
  const { activa: seleccionActiva, limpiar: salirSeleccion, quitar: quitarSeleccion } = multi;
  useEffect(() => {
    if (!seleccionActiva || dialogoMasivo !== null) return;
    const alTecla = (e: KeyboardEvent) => { if (e.key === 'Escape') salirSeleccion(); };
    document.addEventListener('keydown', alTecla);
    return () => document.removeEventListener('keydown', alTecla);
  }, [seleccionActiva, dialogoMasivo, salirSeleccion]);
  // El envío se detuvo a medias: lo aplicado ya no está vigente, así que se recarga y se saca de la selección.
  const cerrarParcial = (aplicados: readonly string[]) => { setDialogoMasivo(null); quitarSeleccion(aplicados); datos.recargar(); };
  const terminarMasivo = () => { setDialogoMasivo(null); salirSeleccion(); datos.recargar(); };
  // La lista de la que se viene (ids) y a dónde volver (Registros con sus filtros) viajan al abrir el detalle.
  const estadoNavegacion = useMemo(() => ({ navegacion: lista.idsNavegacion, origen: `${RUTA_REGISTROS}${search}` }), [lista.idsNavegacion, search]);
  const activas = useMemo(() => datos.bancas.filter(b => !b.archivada || f.cuentas.includes(b.id)), [datos.bancas, f.cuentas]);
  const alAccion = useCallback((clave: ClaveAccion, movimiento: Movimiento) => {
    if (clave !== 'detalle') setAccion({ clave, movimiento });
  }, []);
  const alDenegar = useCallback((motivo: string) => toast.errorMsg(motivo), [toast]);

  const claveFiltros = `${search}|${q}|${f.cuentas.join(',')}`;
  const { filas: filasVisibles, pedirMas } = useFilasVisibles(claveFiltros);
  const gruposVisibles = cantidadGruposVisibles(lista.grupos.map(g => g.filas.length), filasVisibles);
  // La selección global de cuentas es de toda la Wallet: "Limpiar filtros" no la toca (se quita con su píldora).
  const hayFiltros = hayFiltrosActivos({ q: busqueda, cuentas: cuentasComoFiltroPropio({ ids: f.cuentas, origen: f.origenCuentas }), avanzados: f.avanzadosActivos });
  const limpiarFiltros = () => { setBusqueda(''); f.quitarCuentasUrl(); f.limpiarAvanzados(); };
  // Filtro `cat` huérfano: sin lista ni ∑ (un total no sería de esa categoría). Se espera a que carguen las categorías.
  const catHuerfana = f.catDesconocida && !catWallet.cargando;
  // El modal ya mostró "Registro creado exitosamente": aquí solo se cierra y se recarga.
  const alCrear = () => { setCreando(false); datos.recargar(); };

  if (datos.cargando || (f.cat && catWallet.cargando)) {
    return <div aria-busy="true" aria-label="Cargando registros" className="h-80 animate-pulse rounded-2xl bg-w-tarjeta" />;
  }
  if (datos.error) {
    return <Mensaje titulo="No se pudieron cargar los registros" accion={<button type="button" onClick={datos.recargar} className={CLASE_BOTON}>Reintentar</button>} />;
  }

  const comun: ComunFilas = {
    indiceCategorias: catWallet.indice, nombreContraparte: datos.nombreContraparte, nombresCuentas: datos.nombresCuentas,
    hoy: hoyIso, ocultarCantidades, ocultarSuma: ocultarCantidades, estadoNavegacion, contextoAcciones, onAccion: alAccion, onDenegada: alDenegar,
    seleccion: { activa: multi.activa, marcados: multi.seleccion, alternar: multi.alternar },
    personas: contextoPersonas ? { mapa: contextoPersonas.mapa, conocido: contextoPersonas.completo } : undefined,
  };

  return (
    <div aria-busy={datos.recargando || undefined}>
      {antiguedad.descargadoEn != null && <AvisoDatosGuardados descargadoEn={antiguedad.descargadoEn} onReintentar={datos.recargar} />}
      {datos.errorRecarga && <AvisoRecargaFallida onReintentar={datos.recargar} />}
      {multi.activa ? (
        <BarraSeleccionRegistros
          cantidad={multi.seleccion.size} evaluacion={evaluacion} onSalir={salirSeleccion}
          onSeleccionarTodo={() => multi.reemplazar(seleccionarTodo(filasLista))}
          onCategoria={() => abrirMasivo('categoria')} onNota={() => abrirMasivo('nota')} onAnular={() => abrirMasivo('anular')}
        />
      ) : (
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <PeriodoRegistros seleccion={f.seleccion} rangoActual={f.rango} onElegirRapido={f.elegirRapido} onElegirRango={f.elegirRango} onElegirCalendario={f.elegirCalendario} />
        <BuscadorRegistros valor={busqueda} onCambiar={setBusqueda} />
        <FiltroCuentas cuentas={activas} elegidas={f.cuentas} onCambiar={f.elegirCuentas} />
        {puedeCrear && <BotonNuevoMovimiento onClick={() => setCreando(true)} />}
      </div>
      )}

      <FranjaPeriodo
        titulo={multi.activa ? `${textoConteo(multi.seleccion.size)} seleccionados` : f.titulo} flujo={flujoSeleccion ?? lista.flujoTotal} ocultarSuma={ocultarCantidades} mostrarSuma={!catHuerfana}
        conFiltroCuentas={lista.conFiltroCuentas} seleccionActiva={multi.activa} avanzadosActivos={f.avanzadosActivos} onAbrirFiltros={() => setVerFiltros(true)}
      />

      <EnlaceSinIdentificar version={datos.movimientos} />
      {personas.disponible && f.personas.length > 0 && !personas.completo && (
        <p role="status" className="mb-3 text-xs text-w-texto2">El filtro de personas revisó solo parte de los movimientos de este período. Acota las fechas para ver todo.</p>
      )}

      {catHuerfana ? (
        <AvisoCategoriaDesconocida errorCarga={catWallet.error != null} onQuitar={() => f.cambiarAvanzados({ categoria: undefined, subcategoria: undefined })} />
      ) : lista.grupos.length === 0 ? (
        <EstadoVacioRegistros
          hayRegistros={datos.movimientos.length > 0}
          accion={hayFiltros ? <button type="button" onClick={limpiarFiltros} className={CLASE_BOTON}>Limpiar filtros</button> : undefined}
        />
      ) : (
        <>
          {lista.grupos.slice(0, gruposVisibles).map(g => <SemanaRegistros key={g.clave} grupo={g} comun={comun} saldo={saldosGrupos.get(g.clave)} />)}
          {lista.grupos.length > gruposVisibles && <CargaContinua onLlegarAlFinal={pedirMas} filasPintadas={filasVisibles} />}
        </>
      )}

      <EspacioParaBotonFlotante />
      <NuevoRegistroFlotante
        bancas={datos.bancas.filter(b => !b.archivada)}
        tasasUsd={tasasUsd}
        bancaInicialId={bancaInicialDeSeleccion(f.cuentas)}
        onCreado={alCrear}
      />
      {creando && (
        <CrearMovimientoModal
          bancas={datos.bancas.filter(b => !b.archivada)}
          onClose={() => setCreando(false)}
          onCreado={alCrear}
          tasasUsd={tasasUsd}
          bancaInicialId={bancaInicialDeSeleccion(f.cuentas)}
        />
      )}
      {verFiltros && (
        <FiltrosAvanzadosDialogo
          valores={f.valoresAvanzados} categorias={catWallet.categorias}
          onCambiar={f.cambiarAvanzados} onLimpiar={f.limpiarAvanzados} onCerrar={() => setVerFiltros(false)}
        />
      )}
      {f.origenCuentas === 'global' && <PildoraSeleccion cantidad={f.cuentas.length} onQuitar={seleccionGlobal.limpiar} />}
      {dialogoMasivo?.tipo === 'categoria' && dialogoMasivo.tipoCategoria && (
        <DialogoCategoriaMasiva movimientos={dialogoMasivo.movimientos} listaCambio={listaCambio} categorias={catWallet.categorias} tipo={dialogoMasivo.tipoCategoria} ocultarCantidades={ocultarCantidades} onCerrar={() => setDialogoMasivo(null)} onHecho={terminarMasivo} onParcial={cerrarParcial} />
      )}
      {dialogoMasivo?.tipo === 'nota' && <DialogoNotaMasiva movimientos={dialogoMasivo.movimientos} listaCambio={listaCambio} ocultarCantidades={ocultarCantidades} onCerrar={() => setDialogoMasivo(null)} onHecho={terminarMasivo} onParcial={cerrarParcial} />}
      {dialogoMasivo?.tipo === 'anular' && <DialogoAnularMasivo movimientos={dialogoMasivo.movimientos} listaCambio={listaCambio} ocultarCantidades={ocultarCantidades} onCerrar={() => setDialogoMasivo(null)} onHecho={terminarMasivo} onParcial={cerrarParcial} />}
      <ModalesAccionesRegistro
        accion={accion} bancas={datos.bancas} categorias={catWallet.categorias} indiceCategorias={catWallet.indice}
        ocultarCantidades={ocultarCantidades}
        onCerrar={() => setAccion(null)} onHecho={datos.recargar}
      />
    </div>
  );
}

export default PaginaRegistros;
