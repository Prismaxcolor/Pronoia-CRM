import { nombreOperacion } from '../../lib/operacion-galpon';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeftRight, ChevronDown, ChevronUp, Plus, Wallet } from 'lucide-react';
import { BotonAccion, EstadoVacio } from '../../components/ui';
import { EspacioParaBotonFlotante } from '../cochinito/formulario/BotonFlotanteNuevo';
import { useTasasUsd } from '../cochinito/useTasasUsd';
import FilaCuenta from './FilaCuenta';
import FilaCuentaTercero from './FilaCuentaTercero';
import { useCuentasWallet } from './useCuentasWallet';
import { useTercerosCuentas, type TercerosCuentas } from './useTercerosCuentas';
import { asegurarGrupoOtro, mensajeFuenteFallida } from './wallet-terceros-cuentas';
import { useGestionCuentas, type GestionCuentas } from './useGestionCuentas';
import { accionOjoDeCuenta, bancaInicialDeSeleccion, desplazamientoEnGrupo, rutaDetalleCuenta, totalesPorMoneda } from './wallet-cuentas-logica';
import { MONTO_OCULTO, agruparCuentas, formatearMonto, type SeccionGrupo } from './wallet-grupos';
import { PildoraSeleccion } from './InicioPartes';
import NuevoRegistroFlotante from './NuevoRegistroFlotante';
import { depurarSeleccion, estadoCuentaEnSeleccion, idsSeleccionables, useSeleccionCuentas, useWalletPrefs } from './wallet-prefs';

const BOTON_BARRA = 'inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400';

/** Subtotales del grupo, una cifra por moneda (nunca se suman Bs con USD); las cuentas archivadas no cuentan. */
function SubtotalGrupo({ seccion, ocultar, tercerosUsd }: { seccion: SeccionGrupo; ocultar: boolean; tercerosUsd: readonly number[] }) {
  const terceros = tercerosUsd.map(saldo => ({ saldo, moneda: 'USD' }));
  const totales = totalesPorMoneda([...seccion.cuentas.filter(c => !c.archivada), ...terceros]);
  if (totales.length === 0) return null;
  return (
    <span className="text-sm font-medium tabular-nums text-w-texto">
      {totales.map((t, i) => (
        <span key={t.moneda}>{i > 0 && ' · '}{ocultar ? MONTO_OCULTO : formatearMonto(t.total, t.moneda)}</span>
      ))}
    </span>
  );
}

interface BandaProps {
  seccion: SeccionGrupo;
  abierto: boolean;
  idLista: string;
  ocultar: boolean;
  onAlternar: () => void;
  /** Saldos (USD, lado de Pronoia) de los terceros que viven en este grupo ("Otro"); vacío en los demás. */
  tercerosUsd: readonly number[];
}

function BandaGrupo({ seccion, abierto, idLista, ocultar, onAlternar, tercerosUsd }: BandaProps) {
  const n = seccion.cuentas.length + tercerosUsd.length;
  return (
    <button
      type="button"
      onClick={onAlternar}
      aria-expanded={abierto}
      aria-controls={idLista}
      className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-w-grupo px-4 py-4 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-w-acento"
    >
      <span className="text-base text-w-texto2">{seccion.grupo.etiqueta}</span>
      <span className="flex items-center gap-3 text-w-texto2">
        <SubtotalGrupo seccion={seccion} ocultar={ocultar} tercerosUsd={tercerosUsd} />
        <span className="text-sm">{n} {n === 1 ? 'cuenta' : 'cuentas'}</span>
        <span className="rounded-lg bg-w-tarjeta p-2 text-w-acento" aria-hidden="true">
          {abierto ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </span>
      </span>
    </button>
  );
}

interface BarraProps {
  gestion: GestionCuentas;
  verArchivadas: boolean;
  onVerArchivadas: (v: boolean) => void;
  puedeOrdenar: boolean;
  ordenando: boolean;
  onOrdenando: (v: boolean) => void;
  ordenPersonalizado: boolean;
  onRestablecer: () => void;
}

function BarraCuentas({ gestion, verArchivadas, onVerArchivadas, puedeOrdenar, ordenando, onOrdenando, ordenPersonalizado, onRestablecer }: BarraProps) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      {gestion.puedeCrear && <BotonAccion soloEnLinea icono={<Plus size={16} />} onClick={gestion.abrirNueva}>Nueva cuenta</BotonAccion>}
      <label className="flex cursor-pointer select-none items-center gap-1.5 text-xs text-text-secondary">
        <input type="checkbox" checked={verArchivadas} onChange={e => onVerArchivadas(e.target.checked)} className="h-4 w-4 accent-brand-600" />
        Ver archivadas
      </label>
      {puedeOrdenar && (
        <button
          type="button"
          onClick={() => onOrdenando(!ordenando)}
          aria-pressed={ordenando}
          title="Mueve las cuentas dentro de su grupo; el orden se guarda para todos los usuarios y dispositivos"
          className={`${BOTON_BARRA} ${ordenando ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-border bg-surface text-text-secondary hover:bg-surface-hover'}`}
        >
          <ArrowLeftRight size={14} aria-hidden="true" /> {ordenando ? 'Listo' : 'Ordenar cuentas'}
        </button>
      )}
      {ordenando && ordenPersonalizado && (
        <button type="button" onClick={onRestablecer} className="text-xs text-text-secondary underline hover:text-text-primary">Restablecer orden</button>
      )}
    </div>
  );
}

/** Avisos de terceros que no se pudieron leer (un permiso faltante no es un fallo: esa fuente simplemente no se muestra). */
function AvisosTerceros({ terceros }: { terceros: TercerosCuentas }) {
  if (terceros.fuentesConError.length === 0) return null;
  return (
    <div role="alert" className="mb-4 rounded-xl border border-w-borde bg-w-tarjeta p-3 text-sm">
      {terceros.fuentesConError.map(f => <p key={f}>{mensajeFuenteFallida(f)}</p>)}
      <button type="button" onClick={terceros.recargar} className="mt-2 text-xs font-medium text-w-acento underline">Reintentar</button>
    </div>
  );
}

/** Cuentas agrupadas por tipo en orden fijo, cada grupo colapsable (se recuerda); tocar una cuenta abre su detalle. Con crear, editar, archivar, restaurar y ordenar. */
function WalletCuentasPage() {
  const { ocultarCantidades, gruposColapsados, alternarGrupoColapsado } = useWalletPrefs();
  const seleccion = useSeleccionCuentas();
  const navigate = useNavigate();
  const [verArchivadas, setVerArchivadas] = useState(false);
  const [ordenando, setOrdenando] = useState(false);
  const { cuentas, cargando, error, recargar, mover, restablecer, ordenPersonalizado, errorOrden } = useCuentasWallet(verArchivadas);
  const terceros = useTercerosCuentas();
  const gestion = useGestionCuentas({ cuentas, recargar });
  const tasasUsd = useTasasUsd();
  const secciones = useMemo(() => asegurarGrupoOtro(agruparCuentas(cuentas), terceros.cuentas.length > 0), [cuentas, terceros.cuentas.length]);
  const tercerosUsd = useMemo(() => terceros.cuentas.map(t => t.saldoUsd), [terceros.cuentas]);
  const idsGlobal = useMemo(() => cuentas.map(c => c.id), [cuentas]);
  // Las cuentas archivadas (visibles con "Ver archivadas") nunca cuentan en la selección global.
  const idsNoArchivadas = useMemo(() => idsSeleccionables(cuentas), [cuentas]);
  const idsSeleccion = useMemo<ReadonlySet<string>>(() => new Set(depurarSeleccion([...seleccion.seleccionadas], idsNoArchivadas)), [seleccion.seleccionadas, idsNoArchivadas]);

  if (cargando && cuentas.length === 0) {
    return <div aria-busy="true" aria-label="Cargando cuentas" className="h-64 animate-pulse rounded-2xl bg-w-tarjeta" />;
  }

  if (error) {
    return (
      <div role="status" className="rounded-2xl bg-w-tarjeta p-8 text-center">
        <p className="text-lg font-medium">No se pudieron cargar las cuentas</p>
        <button type="button" onClick={recargar} className="mt-4 rounded-lg bg-w-acento px-4 py-2 text-sm font-medium text-w-sobre-acento">Reintentar</button>
      </div>
    );
  }

  const mueve = (id: string, idsGrupo: string[], sentido: -1 | 1) => {
    const d = desplazamientoEnGrupo(idsGlobal, idsGrupo, id, sentido);
    return d === null ? undefined : () => mover(id, d);
  };

  return (
    <div>
      <BarraCuentas
        gestion={gestion}
        verArchivadas={verArchivadas}
        onVerArchivadas={setVerArchivadas}
        puedeOrdenar={cuentas.length > 1}
        ordenando={ordenando}
        onOrdenando={setOrdenando}
        ordenPersonalizado={ordenPersonalizado}
        onRestablecer={restablecer}
      />
      {errorOrden && <p role="alert" className="mb-3 text-sm text-w-negativo">{errorOrden}</p>}
      <AvisosTerceros terceros={terceros} />

      {secciones.length === 0 ? (
        <EstadoVacio
          icono={<Wallet size={28} />}
          mensaje="Aún no hay cuentas registradas"
          descripcion={`Una cuenta es un lugar donde ${nombreOperacion} guarda dinero: una caja de efectivo, un banco o un exchange.`}
          accion={gestion.puedeCrear ? { etiqueta: 'Crear la primera cuenta', onClick: gestion.abrirNueva, soloEnLinea: true } : undefined}
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-w-borde">
          {secciones.map(seccion => {
            const clave = seccion.grupo.clave;
            const abierto = !gruposColapsados.has(clave);
            const idLista = `grupo-${clave}`;
            const idsGrupo = seccion.cuentas.map(c => c.id);
            return (
              <section key={clave} aria-label={seccion.grupo.etiqueta}>
                <BandaGrupo seccion={seccion} abierto={abierto} idLista={idLista} ocultar={ocultarCantidades} onAlternar={() => alternarGrupoColapsado(clave)} tercerosUsd={clave === 'otro' ? tercerosUsd : []} />
                {abierto && (
                  <ul id={idLista} className="divide-y divide-w-borde bg-w-tarjeta">
                    {seccion.cuentas.map(c => (
                      <FilaCuenta
                        key={c.id}
                        banca={c}
                        enmascarar={ocultarCantidades}
                        estado={estadoCuentaEnSeleccion(idsSeleccion, c.id)}
                        modoMultiple={seleccion.modoMultiple}
                        onTocarOjo={() => (accionOjoDeCuenta(c) === 'seleccionar' ? seleccion.tocar(c.id) : navigate(rutaDetalleCuenta(c.id)))}
                        onMantenerOjo={() => (accionOjoDeCuenta(c) === 'seleccionar' ? seleccion.mantener(c.id) : navigate(rutaDetalleCuenta(c.id)))}
                        gestion={gestion}
                        orden={ordenando ? { onAntes: mueve(c.id, idsGrupo, -1), onDespues: mueve(c.id, idsGrupo, 1) } : undefined}
                      />
                    ))}
                    {clave === 'otro' && terceros.cuentas.map(t => <FilaCuentaTercero key={t.clave} tercero={t} enmascarar={ocultarCantidades} />)}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
      <EspacioParaBotonFlotante />
      <NuevoRegistroFlotante
        bancas={cuentas.filter(c => !c.archivada)}
        tasasUsd={tasasUsd}
        bancaInicialId={bancaInicialDeSeleccion([...idsSeleccion])}
        onCreado={recargar}
      />
      {seleccion.modoMultiple && idsSeleccion.size > 0 && <PildoraSeleccion cantidad={idsSeleccion.size} onQuitar={seleccion.limpiar} />}
      {gestion.modal}
    </div>
  );
}

export default WalletCuentasPage;
