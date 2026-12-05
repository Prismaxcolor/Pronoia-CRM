import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import type { Movimiento } from '@shared/types/index.js';
import { useAuth } from '../../hooks/use-auth-context';
import { useToast } from '../../hooks/use-toast-context';
import { useCategorias } from '../cochinito/categorias/useCategorias';
import ModalesAccionesRegistro, { type AccionEnCurso } from './registros/ModalesAccionesRegistro';
import { ListaFilasRegistro, type ComunFilas } from './registros/SemanaRegistros';
import type { ClaveAccion, ContextoAcciones } from './registros/registros-acciones';
import { idsNavegacionDeFilas } from './registros/registros-patas';
import { useRegistrosWallet } from './registros/useRegistrosWallet';
import { useResumenLecturas } from '../../lib/offline/use-lecturas';
import { avisoRecorteOffline, filasRecientes, recientesVisibles, textoContador, ultimasFilas } from './inicio-recientes';
import { rutaRegistros } from './wallet-cuentas-logica';
import { useHoyNegocio } from './useHoyNegocio';
import { useWalletPrefs } from './wallet-prefs';

const RUTA_INICIO = '/wallet';
const PREFIJO_MOVIMIENTOS = ['/api/cochinito/movimientos'] as const;
const ENLACE = 'inline-flex items-center gap-1 rounded-lg text-sm font-medium text-w-acento focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento';
const BOTON_MAS = 'mx-auto mt-3 block rounded-lg border border-w-borde bg-w-tarjeta px-4 py-2 text-sm font-medium text-w-acento focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento';

interface Props {
  /** Cuentas elegidas en el Inicio; vacío = todas las visibles. */
  idsSeleccionados: readonly string[];
  /** Todas las cuentas que muestra el Inicio (base cuando no hay selección). */
  idsVisibles: readonly string[];
  /** Cambia cuando el Inicio registra un movimiento nuevo: recarga la lista. */
  versionDatos: number;
  /** Una acción sobre una fila cambió saldos: el Inicio recarga sus cuentas. */
  onCambio: () => void;
  /**
   * Modo "detalle de una cuenta": solo los `maximo` más recientes, con "Mostrar más" que abre Registros de esas cuentas
   * (no cambia la selección global), y la tarjeta no se dibuja si no hay registros. Sin esto es la lista del Inicio.
   */
  maximo?: number;
}

function Aviso({ texto, accion }: { texto: string; accion?: React.ReactNode }) {
  return (
    <div role="status" className="rounded-2xl bg-w-tarjeta p-6 text-center text-sm text-w-texto2">
      <p>{texto}</p>
      {accion}
    </div>
  );
}

/** Registros recientes bajo los saldos del Inicio: respetan las cuentas elegidas, crecen por tandas y enlazan a Registros. */
function RegistrosRecientes({ idsSeleccionados, idsVisibles, versionDatos, onCambio, maximo }: Props) {
  const { ocultarCantidades } = useWalletPrefs();
  const { tienePermiso } = useAuth();
  const toast = useToast();
  const datos = useRegistrosWallet();
  const catWallet = useCategorias();
  const [accion, setAccion] = useState<AccionEnCurso | null>(null);
  const [tandas, setTandas] = useState({ clave: '', n: 0 });
  const { hoyIso } = useHoyNegocio();
  const primeraVersion = useRef(versionDatos);
  const { recargar } = datos;
  const resumenLecturas = useResumenLecturas(PREFIJO_MOVIMIENTOS);
  const deCache = resumenLecturas.hayCache;

  useEffect(() => {
    if (versionDatos !== primeraVersion.current) { primeraVersion.current = versionDatos; recargar(); }
  }, [versionDatos, recargar]);

  const ids = idsSeleccionados.length > 0 ? idsSeleccionados : idsVisibles;
  const clave = ids.join(',');
  // Al cambiar las cuentas elegidas la lista vuelve a su tamaño inicial (y volver a una selección anterior no recupera lo ampliado).
  if (tandas.clave !== clave) setTandas({ clave, n: 0 });
  const tandasExtra = tandas.clave === clave ? tandas.n : 0;
  const filas = useMemo(() => filasRecientes(datos.movimientos, datos.monedasCuentas, ids), [datos.movimientos, datos.monedasCuentas, ids]);
  const { visibles, restantes, total } = useMemo(
    () => (maximo === undefined ? recientesVisibles(filas, hoyIso, tandasExtra) : ultimasFilas(filas, maximo)),
    [filas, hoyIso, tandasExtra, maximo],
  );
  const modoCuenta = maximo !== undefined;

  const avisoCache = avisoRecorteOffline(deCache, datos.movimientos.length);

  const contextoAcciones = useMemo<ContextoAcciones>(() => ({
    puedeEditar: tienePermiso('cochinito', 'editar'),
    puedeVerMesa: tienePermiso('mesa_cambio', 'ver'),
    hayCategorias: catWallet.categorias.length > 0,
    cuentasNoEditables: new Set(datos.bancas.filter(b => b.puedeEditar === false).map(b => b.id)),
    cuentasVisibles: new Set(datos.bancas.map(b => b.id)),
  }), [tienePermiso, catWallet.categorias.length, datos.bancas]);
  const estadoNavegacion = useMemo(() => ({ navegacion: idsNavegacionDeFilas(visibles), origen: RUTA_INICIO }), [visibles]);
  const alAccion = useCallback((c: ClaveAccion, m: Movimiento) => { if (c !== 'detalle') setAccion({ clave: c, movimiento: m }); }, []);
  const alDenegar = useCallback((motivo: string) => toast.errorMsg(motivo), [toast]);
  const alHecho = useCallback(() => { recargar(); onCambio(); }, [recargar, onCambio]);

  const comun: ComunFilas = {
    indiceCategorias: catWallet.indice, nombreContraparte: datos.nombreContraparte, nombresCuentas: datos.nombresCuentas,
    hoy: hoyIso, ocultarCantidades, ocultarSuma: ocultarCantidades, estadoNavegacion, contextoAcciones,
    onAccion: alAccion, onDenegada: alDenegar,
  };

  // Detalle de una cuenta sin registros: la tarjeta no aparece (como en la app); los errores y la carga sí se muestran.
  if (modoCuenta && !datos.cargando && !datos.error && total === 0) return null;

  return (
    <section aria-label={modoCuenta ? 'Resumen de los últimos registros' : 'Registros recientes'} className="mt-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-medium">
          {modoCuenta ? 'Resumen de los últimos registros' : 'Registros recientes'}
          {!modoCuenta && idsSeleccionados.length > 0 && <span className="font-normal text-w-texto2"> · {idsSeleccionados.length} {idsSeleccionados.length === 1 ? 'cuenta' : 'cuentas'}</span>}
        </h2>
        {!modoCuenta && (
          <Link to={rutaRegistros(idsSeleccionados)} className={ENLACE}>
            Ver todos en Registros <ChevronRight size={16} aria-hidden="true" />
          </Link>
        )}
      </div>
      {modoCuenta && <p className="-mt-2 mb-3 text-sm text-w-texto2">¿Cuál fue la última transacción que hice?</p>}

      {datos.cargando ? (
        <div aria-busy="true" aria-label="Cargando registros" className="h-48 animate-pulse rounded-2xl bg-w-tarjeta" />
      ) : datos.error ? (
        <Aviso texto="No se pudieron cargar los registros." accion={<button type="button" onClick={recargar} className={`mt-3 ${ENLACE} underline`}>Reintentar</button>} />
      ) : total === 0 ? (
        <Aviso texto={idsSeleccionados.length > 0 ? 'Las cuentas elegidas aún no tienen registros.' : 'Aún no hay registros.'} />
      ) : (
        <div aria-busy={datos.recargando || undefined}>
          <div className="overflow-hidden rounded-2xl border border-w-borde bg-w-tarjeta">
            <ListaFilasRegistro filas={visibles} comun={comun} />
          </div>
          {avisoCache && <p role="status" className="mt-2 text-center text-xs text-w-texto2">{avisoCache}</p>}
          {!modoCuenta && <p className="mt-2 text-center text-xs text-w-texto2">{textoContador(visibles.length, total, deCache)}</p>}
          {restantes > 0 && !modoCuenta && (
            <button type="button" onClick={() => setTandas({ clave, n: tandasExtra + 1 })} className={BOTON_MAS}>
              Ver más ({restantes} restantes)
            </button>
          )}
          {restantes > 0 && modoCuenta && (
            <Link to={rutaRegistros(ids)} className={`${BOTON_MAS} w-fit`}>Mostrar más</Link>
          )}
        </div>
      )}

      <ModalesAccionesRegistro
        accion={accion} bancas={datos.bancas} categorias={catWallet.categorias} indiceCategorias={catWallet.indice}
        ocultarCantidades={ocultarCantidades}
        onCerrar={() => setAccion(null)} onHecho={alHecho}
      />
    </section>
  );
}

export default RegistrosRecientes;
