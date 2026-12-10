import { nombreOperacion } from '../../lib/operacion-galpon';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, Plus } from 'lucide-react';
import { AlertaItem, BotonAccion } from '../../components/ui';
import { useAuth } from '../../hooks/use-auth-context';
import CrearMovimientoModal from '../cochinito/CrearMovimientoModal';
import { EspacioParaBotonFlotante } from '../cochinito/formulario/BotonFlotanteNuevo';
import { useTasasUsd } from '../cochinito/useTasasUsd';
import EstructuraGastosInicio from './EstructuraGastosInicio';
import PanoramaSecciones from './panorama/PanoramaSecciones';
import NuevoRegistroFlotante from './NuevoRegistroFlotante';
import { AtajosInicio, BarraSeleccion, PildoraSeleccion, ResumenSaldo } from './InicioPartes';
import RegistrosRecientes from './RegistrosRecientes';
import TileCuenta from './TileCuenta';
import TendenciaSaldoInicio from './saldo/TendenciaSaldoInicio';
import EnviarFondosAlcoven from './EnviarFondosAlcoven';
import { useTercerosCuentas } from './useTercerosCuentas';
import { useCuentasWallet } from './useCuentasWallet';
import { useGestionCuentas, type GestionCuentas } from './useGestionCuentas';
import { bancaInicialDeSeleccion, conteoSaldosNegativos, rutaDetalleCuenta } from './wallet-cuentas-logica';
import { depurarSeleccion, estadoCuentaEnSeleccion, useSeleccionCuentas, useWalletPrefs } from './wallet-prefs';

const SKELETONS = Array.from({ length: 8 }, (_, i) => i);
/** Mosaico de 3 columnas en cualquier ancho, como en la app. */
const CUADRICULA = 'grid grid-cols-3 gap-2 sm:gap-3';

function EstadoPantalla({ titulo, detalle, accion }: { titulo: string; detalle: string; accion?: React.ReactNode }) {
  return (
    <div role="status" className="rounded-2xl bg-w-tarjeta p-8 text-center">
      <p className="text-lg font-medium">{titulo}</p>
      <p className="mt-1 text-sm text-w-texto2">{detalle}</p>
      {accion && <div className="mt-4">{accion}</div>}
    </div>
  );
}

function AlertaNegativos({ cantidad }: { cantidad: number }) {
  if (cantidad === 0) return null;
  return (
    <section aria-label="Alertas" className="mb-5">
      <ul>
        <AlertaItem
          severidad="amarilla"
          texto={`${cantidad} ${cantidad === 1 ? 'cuenta tiene' : 'cuentas tienen'} saldo negativo`}
          detalle="En esas cuentas ha salido más dinero del que se registró como entrada. Revisa si falta registrar algún ingreso, un saldo inicial o una transferencia."
        />
      </ul>
    </section>
  );
}

function EncabezadoMisCuentas({ gestion }: { gestion: GestionCuentas }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-base font-medium">Mis cuentas en Wallet</h2>
      <div className="flex items-center gap-3">
        {gestion.puedeCrear && (
          <BotonAccion soloEnLinea variante="secundario" icono={<Plus size={14} />} onClick={gestion.abrirNueva}>Nueva cuenta</BotonAccion>
        )}
        <Link to="/wallet/cuentas" className="inline-flex items-center gap-1 rounded-lg text-sm font-medium text-w-acento focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento">
          Ver cuentas <ChevronRight size={16} aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}

function Cargando() {
  return (
    <div aria-busy="true" aria-label="Cargando cuentas">
      <div className="mb-5 h-28 animate-pulse rounded-xl border border-border bg-surface-hover" />
      <div className={CUADRICULA}>
        {SKELETONS.map(i => <div key={i} className="h-[4.5rem] animate-pulse rounded-xl border border-border bg-surface-hover" />)}
      </div>
    </div>
  );
}

/** Inicio de la Wallet nueva: saldo total, mosaicos de cuentas seleccionables y acceso a registros, detalle y movimientos. */
function WalletInicioPage() {
  const { tienePermiso } = useAuth();
  const navigate = useNavigate();
  const { ocultarCantidades } = useWalletPrefs();
  const seleccion = useSeleccionCuentas();
  const { cuentas, cargando, error, recargar } = useCuentasWallet();
  const gestion = useGestionCuentas({ cuentas, recargar });
  const tasasUsd = useTasasUsd();
  const tercerosCuentas = useTercerosCuentas();
  const [registrando, setRegistrando] = useState(false);

  const idsVisibles = useMemo(() => cuentas.map(c => c.id), [cuentas]);
  // La selección global puede traer cuentas que ya no se ven (archivadas, sin permiso): solo cuentan las que existen aquí.
  const ids = useMemo(() => depurarSeleccion([...seleccion.seleccionadas], idsVisibles), [seleccion.seleccionadas, idsVisibles]);
  const idsSet = useMemo<ReadonlySet<string>>(() => new Set(ids), [ids]);
  const seleccionadas = useMemo(() => cuentas.filter(c => idsSet.has(c.id)), [cuentas, idsSet]);
  const base = seleccionadas.length > 0 ? seleccionadas : cuentas;
  const [versionRegistros, setVersionRegistros] = useState(0);
  const [versionGastos, setVersionGastos] = useState(0);
  const { establecer } = seleccion;
  // INI-24: terceros en el total solo con el permiso de cada fuente; cada fuente carga y falla por separado.
  const terceros = useMemo(() => ({
    permisos: { proveedores: tienePermiso('proveedores', 'ver'), clientes: tienePermiso('clientes', 'ver') },
    datos: { totalUsd: tercerosCuentas.totalUsd, cargando: tercerosCuentas.cargando, fuentesConError: tercerosCuentas.fuentesConError },
  }), [tienePermiso, tercerosCuentas.totalUsd, tercerosCuentas.cargando, tercerosCuentas.fuentesConError]);
  const hayIdsViejos =!cargando && cuentas.length > 0 && ids.length !== seleccion.seleccionadas.size;

  // Limpia de lo guardado las cuentas que ya no existen, para que "Registros" y Estadísticas no filtren por fantasmas.
  useEffect(() => { if (hayIdsViejos) establecer(ids); }, [hayIdsViejos, establecer, ids]);

  // El modal ya mostró "Registro creado exitosamente": aquí solo se cierra y se recarga lo que depende de los datos.
  const alCrear = () => { setRegistrando(false); recargar(); setVersionRegistros(v => v + 1); setVersionGastos(v => v + 1); };
  // Una acción sobre un registro reciente (editar, anular) cambió saldos y gastos: recarga cuentas y dona (la lista ya se recarga sola).
  const alCambiarRegistro = () => { recargar(); setVersionGastos(v => v + 1); };

  if (cargando && cuentas.length === 0) return <Cargando />;

  if (error) {
    return (
      <EstadoPantalla
        titulo="No se pudieron cargar las cuentas"
        detalle="Revisa tu conexión e inténtalo de nuevo."
        accion={<button type="button" onClick={recargar} className="rounded-lg bg-w-acento px-4 py-2 text-sm font-medium text-w-sobre-acento">Reintentar</button>}
      />
    );
  }

  if (cuentas.length === 0) {
    return (
      <>
        <EstadoPantalla
          titulo="Aún no hay cuentas"
          detalle={`Una cuenta es un lugar donde ${nombreOperacion} guarda dinero: una caja, un banco o un exchange.`}
          accion={gestion.puedeCrear ? <BotonAccion soloEnLinea icono={<Plus size={16} />} onClick={gestion.abrirNueva}>Crear la primera cuenta</BotonAccion> : undefined}
        />
        {gestion.modal}
      </>
    );
  }

  return (
    <div>
      {tienePermiso('cochinito', 'crear') && (
        <div className="mb-4 flex flex-wrap justify-end gap-2">
          <EnviarFondosAlcoven cuentas={cuentas} onEnviado={alCrear} />
          <BotonAccion soloEnLinea icono={<Plus size={16} />} onClick={() => setRegistrando(true)}>Nuevo movimiento</BotonAccion>
        </div>
      )}
      <AlertaNegativos cantidad={conteoSaldosNegativos(cuentas)} />
      <ResumenSaldo base={base} totalCuentas={cuentas.length} cantidadSeleccionadas={seleccionadas.length} tasas={tasasUsd} ocultar={ocultarCantidades} terceros={terceros} />
      <EncabezadoMisCuentas gestion={gestion} />
      <ul className={CUADRICULA}>
        {cuentas.map(c => (
          <li key={c.id}>
            <TileCuenta
              banca={c}
              estado={estadoCuentaEnSeleccion(idsSet, c.id)}
              modoMultiple={seleccion.modoMultiple}
              ocultarTodo={ocultarCantidades}
              onTocar={() => seleccion.tocar(c.id)}
              onMantener={() => seleccion.mantener(c.id)}
            />
          </li>
        ))}
      </ul>
      <BarraSeleccion
        ids={ids}
        onSeleccionarTodo={seleccion.limpiar}
        onDetalle={() => { if (ids.length === 1) navigate(rutaDetalleCuenta(ids[0])); }}
      />
      <AtajosInicio />
      <PanoramaSecciones seleccionadas={seleccion.seleccionadas} />
      <EstructuraGastosInicio
        cuentas={cuentas}
        idsSeleccionados={ids}
        tasaBinance={tasasUsd.tasas.binance?.tasa ?? null}
        cargandoTasas={tasasUsd.cargando}
        ocultar={ocultarCantidades}
        versionDatos={versionGastos}
      />
      <RegistrosRecientes idsSeleccionados={ids} idsVisibles={idsVisibles} versionDatos={versionRegistros} onCambio={alCambiarRegistro} />
      <TendenciaSaldoInicio idsSeleccionados={ids} version={versionRegistros + versionGastos} ocultar={ocultarCantidades} />
      <EspacioParaBotonFlotante />
      <NuevoRegistroFlotante
        bancas={cuentas}
        tasasUsd={tasasUsd}
        bancaInicialId={bancaInicialDeSeleccion(ids)}
        onCreado={alCrear}
      />
      {registrando && (
        <CrearMovimientoModal
          bancas={cuentas}
          tasasUsd={tasasUsd}
          bancaInicialId={bancaInicialDeSeleccion(ids)}
          onClose={() => setRegistrando(false)}
          onCreado={alCrear}
        />
      )}
      {seleccion.modoMultiple && ids.length > 0 && <PildoraSeleccion cantidad={ids.length} onQuitar={seleccion.limpiar} />}
      {gestion.modal}
    </div>
  );
}

export default WalletInicioPage;
