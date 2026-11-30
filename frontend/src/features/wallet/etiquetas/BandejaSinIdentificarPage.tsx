import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import type { ItemColaSinIdentificar } from '@shared/types/entidades-wallet.js';
import { useAuth } from '../../../hooks/use-auth-context';
import { obtenerBancasOError } from '../../../services/banca-service';
import { useCategorias } from '../../cochinito/categorias/useCategorias';
import { useWalletPrefs } from '../wallet-prefs';
import SelectorPersonaDialogo from './SelectorPersonaDialogo';
import TarjetaSinIdentificar from './TarjetaSinIdentificar';
import { useBandeja } from './useBandeja';
import { useCatalogoPersonas, useRecientesPersonas } from './useCatalogoPersonas';
import { estadoDeBandeja, hayMasTarjetas, mensajeDeFallo, ordenarItems, textoPendientes, type OrdenBandeja } from './bandeja-logica';

const BOTON = 'min-h-[44px] rounded-lg border border-w-borde bg-w-tarjeta px-4 text-sm font-medium text-w-texto hover:bg-w-grupo focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento disabled:opacity-50';

function useNombresCuentas(): ReadonlyMap<string, string> {
  const [nombres, setNombres] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => {
    let vigente = true;
    obtenerBancasOError({ incluirArchivadas: true })
      .then(b => { if (vigente) setNombres(new Map(b.map(x => [x.id, x.nombre]))); })
      .catch(() => { /* sin nombres de cuenta la tarjeta sigue mostrando fecha, nota y monto */ });
    return () => { vigente = false; };
  }, []);
  return nombres;
}

function Aviso({ rol, children }: { rol: 'status' | 'alert'; children: React.ReactNode }) {
  return <div role={rol} className="rounded-2xl bg-w-tarjeta p-8 text-center text-sm text-w-texto2">{children}</div>;
}

function SelectorOrden({ orden, onCambiar }: { orden: OrdenBandeja; onCambiar: (o: OrdenBandeja) => void }) {
  return (
    <div role="group" aria-label="Ordenar" className="flex overflow-hidden rounded-lg border border-w-borde text-xs">
      {([['reciente', 'Más reciente'], ['monto', 'Mayor monto']] as const).map(([clave, texto]) => (
        <button
          key={clave} type="button" aria-pressed={orden === clave} onClick={() => onCambiar(clave)}
          className={`min-h-[44px] px-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-w-acento ${orden === clave ? 'bg-w-acento text-w-sobre-acento' : 'bg-w-tarjeta text-w-texto2'}`}
        >
          {texto}
        </button>
      ))}
    </div>
  );
}

/**
 * Bandeja «Sin identificar» (/wallet/sin-identificar): los movimientos a los que el sistema no pudo ponerles persona con
 * seguridad. Cada decisión enseña al sistema (por eso se pregunta). Solo cambia etiquetas: nunca montos ni saldos.
 */
function BandejaSinIdentificarPage() {
  const { ocultarCantidades } = useWalletPrefs();
  const { tienePermiso, usuario } = useAuth();
  const bandeja = useBandeja();
  const catalogo = useCatalogoPersonas();
  const categorias = useCategorias();
  const cuentas = useNombresCuentas();
  const { recientesIds, recordar } = useRecientesPersonas(usuario?.id);
  const [orden, setOrden] = useState<OrdenBandeja>('reciente');
  const [buscando, setBuscando] = useState<ItemColaSinIdentificar | null>(null);
  const puedeDecidir = tienePermiso('cochinito', 'editar');
  const items = useMemo(() => ordenarItems(bandeja.items, orden), [bandeja.items, orden]);
  const estado = estadoDeBandeja({ cargando: bandeja.cargando, error: bandeja.fallo?.error ?? null, items: bandeja.items });

  return (
    <section aria-labelledby="titulo-bandeja">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="titulo-bandeja" className="text-xl font-bold text-w-texto">Sin identificar</h2>
          <p className="text-sm text-w-texto2">{estado === 'lista' || estado === 'vacio' ? textoPendientes(bandeja.total) : 'Movimientos sin persona asignada.'} Tus respuestas enseñan al sistema.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {(usuario?.rol === 'superadmin' || usuario?.rol === 'administracion') && (
            <Link to="/wallet/personas" className="min-h-[44px] content-center text-sm font-medium text-w-acento underline focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento">Administrar la lista de personas</Link>
          )}
          {estado === 'lista' && <SelectorOrden orden={orden} onCambiar={setOrden} />}
        </div>
      </div>

      {estado === 'cargando' && <div aria-busy="true" aria-label="Cargando la bandeja" className="h-64 animate-pulse rounded-2xl bg-w-tarjeta" />}
      {estado === 'error' && bandeja.fallo && (
        <Aviso rol="alert">
          <p>{mensajeDeFallo(bandeja.fallo.status, bandeja.fallo.error)}</p>
          {bandeja.fallo.status !== 503 && <button type="button" onClick={bandeja.recargar} className={`mt-4 ${BOTON}`}>Reintentar</button>}
        </Aviso>
      )}
      {estado === 'vacio' && (
        <Aviso rol="status">
          <CheckCircle2 size={32} aria-hidden="true" className="mx-auto mb-2 text-w-positivo" />
          <p className="text-lg font-medium text-w-texto">Todo identificado</p>
          <p className="mt-1">No hay movimientos esperando una persona.</p>
          <Link to="/wallet/registros" className={`mt-4 inline-flex items-center ${BOTON}`}>Ir a Registros</Link>
        </Aviso>
      )}
      {estado === 'lista' && (
        <>
          <ul className="space-y-3" aria-label="Movimientos sin identificar">
            {items.map(item => (
              <TarjetaSinIdentificar
                key={item.movimiento.id} item={item}
                categoria={item.movimiento.categoriaId ? categorias.indice.get(item.movimiento.categoriaId) : undefined}
                nombreCuenta={cuentas.get(item.movimiento.bancaOrigenId)}
                ocultarCantidades={ocultarCantidades} ocupada={bandeja.ocupados.has(item.movimiento.id)} puedeDecidir={puedeDecidir}
                error={bandeja.errores.get(item.movimiento.id)}
                onDecidir={d => { if (d.tipo === 'persona') recordar(d.entidadId); void bandeja.decidir(item, d); }}
                onBuscar={() => setBuscando(item)}
              />
            ))}
          </ul>
          {hayMasTarjetas(bandeja.items.length, bandeja.total) && (
            <div className="mt-4 text-center">
              <button type="button" onClick={() => void bandeja.cargarMas()} disabled={bandeja.cargandoMas} className={BOTON}>
                {bandeja.cargandoMas ? 'Cargando…' : `Continuar (${bandeja.total - bandeja.items.length} más)`}
              </button>
            </div>
          )}
        </>
      )}

      {bandeja.reciente && (
        <div role="status" className="fixed inset-x-4 bottom-20 z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-w-borde bg-w-tarjeta px-4 py-3 text-sm text-w-texto shadow-lg">
          <span>{bandeja.reciente.texto}</span>
          {bandeja.reciente.puedeDeshacer && <button type="button" onClick={() => void bandeja.deshacer()} className="min-h-[44px] font-semibold text-w-acento underline focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento">Deshacer</button>}
        </div>
      )}

      {buscando && (
        <SelectorPersonaDialogo
          titulo="¿De quién es este movimiento?" modo="una" entidades={catalogo.entidades} cargando={catalogo.cargando}
          fallo={catalogo.fallo} onReintentar={catalogo.recargar} sugeridas={buscando.sugerencias} recientesIds={recientesIds}
          puedeAgregar={usuario?.rol === 'superadmin' || usuario?.rol === 'administracion'}
          onElegir={e => { recordar(e.id); void bandeja.decidir(buscando, { tipo: 'persona', entidadId: e.id, nombre: e.nombre }); setBuscando(null); }}
          onCerrar={() => setBuscando(null)}
        />
      )}
    </section>
  );
}

export default BandejaSinIdentificarPage;
