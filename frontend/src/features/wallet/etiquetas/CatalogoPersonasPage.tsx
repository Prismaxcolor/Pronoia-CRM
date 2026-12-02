import SelectLegible from '../../../components/SelectLegible';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { ClaseEntidad, EntidadWallet } from '@shared/types/entidades-wallet.js';
import { useAuth } from '../../../hooks/use-auth-context';
import { useToast } from '../../../hooks/use-toast-context';
import { cambiarActivoEntidad, crearEntidad, esFalloEtiquetas } from '../../../services/entidades-wallet-service';
import { colorTextoSobre } from '../../cochinito/categorias/categorias-logica';
import { mensajeDeFallo } from './bandeja-logica';
import { normalizarBusqueda } from './etiquetas-logica';
import { useCatalogoPersonas } from './useCatalogoPersonas';

const CLASES: ReadonlyArray<{ valor: ClaseEntidad; etiqueta: string }> = [
  { valor: 'persona', etiqueta: 'Persona' }, { valor: 'empresa', etiqueta: 'Empresa' },
  { valor: 'vehiculo', etiqueta: 'Vehículo' }, { valor: 'otra', etiqueta: 'Otra' },
];
/** Colores para elegir (distinguibles; el nombre siempre va en texto, el color solo ayuda a reconocer). */
const COLORES = ['#0072B2', '#E69F00', '#CC79A7', '#56B4E9', '#009E73', '#6A3D9A', '#8C6D46', '#5B6770'] as const;
const ENTRADA = 'w-full rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400';
const BOTON = 'min-h-[44px] rounded-lg px-4 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-50';

const puedeAdministrar = (rol: string | undefined): boolean => rol === 'superadmin' || rol === 'administracion';

function FormularioAlta({ onCreada }: { onCreada: () => void }) {
  const toast = useToast();
  const nombreId = useId();
  const [nombre, setNombre] = useState('');
  const [clase, setClase] = useState<ClaseEntidad>('persona');
  const [color, setColor] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    const limpio = nombre.trim();
    if (limpio === '') { setError('Escribe el nombre.'); return; }
    setGuardando(true);
    setError(null);
    // El alta es idempotente en el servidor: un doble toque devuelve la misma persona.
    const r = await crearEntidad({ nombre: limpio, clase, color });
    setGuardando(false);
    if (esFalloEtiquetas(r)) { setError(mensajeDeFallo(r.status, r.error)); return; }
    toast.exito(r.repetida ? `«${r.entidad.nombre}» ya estaba en la lista.` : `«${r.entidad.nombre}» agregada a la lista.`);
    setNombre('');
    setColor(null);
    onCreada();
  };

  return (
    <form onSubmit={e => void guardar(e)} noValidate className="space-y-3 rounded-2xl border border-border bg-surface p-4">
      <h3 className="text-base font-semibold text-text-primary">Agregar persona o entidad</h3>
      <div>
        <label htmlFor={nombreId} className="mb-1 block text-sm font-medium text-text-primary">Nombre</label>
        <input id={nombreId} value={nombre} onChange={ev => setNombre(ev.target.value)} maxLength={80} autoComplete="off" className={ENTRADA} aria-invalid={error ? true : undefined} />
      </div>
      <label className="block text-sm font-medium text-text-primary">
        Tipo
        <SelectLegible value={clase} onChange={ev => setClase(ev.target.value as ClaseEntidad)} className={`mt-1 ${ENTRADA}`}>
          {CLASES.map(c => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}
        </SelectLegible>
      </label>
      <fieldset>
        <legend className="mb-1 text-sm font-medium text-text-primary">Color (opcional)</legend>
        <div className="flex flex-wrap gap-2">
          {COLORES.map(c => (
            <button
              key={c} type="button" aria-pressed={color === c} aria-label={`Color ${c}`} onClick={() => setColor(color === c ? null : c)}
              style={{ backgroundColor: c, color: colorTextoSobre(c) }}
              className={`h-11 w-11 rounded-full border-2 text-sm font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${color === c ? 'border-text-primary' : 'border-transparent'}`}
            >
              {color === c ? '✓' : ''}
            </button>
          ))}
        </div>
      </fieldset>
      <p className="text-xs text-text-secondary">Esto solo agrega una etiqueta a la lista. No crea ningún proveedor, cliente ni estado de cuenta.</p>
      {error && <p role="alert" className="text-sm text-w-negativo">{error}</p>}
      <button type="submit" disabled={guardando} className={`${BOTON} bg-brand-600 text-white hover:bg-brand-700`}>{guardando ? 'Guardando…' : 'Agregar a la lista'}</button>
    </form>
  );
}

function FilaPersona({ e, onCambio }: { e: EntidadWallet; onCambio: () => void }) {
  const toast = useToast();
  const [ocupada, setOcupada] = useState(false);
  const alternar = async () => {
    setOcupada(true);
    const r = await cambiarActivoEntidad(e.id, !e.activo);
    setOcupada(false);
    if (esFalloEtiquetas(r)) { toast.errorMsg(mensajeDeFallo(r.status, r.error)); return; }
    onCambio();
  };
  return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded-full border border-border" style={e.color ? { backgroundColor: e.color } : undefined} />
      <span className="min-w-0 flex-1">
        <span className={`block break-words text-sm font-medium ${e.activo ? 'text-text-primary' : 'text-text-muted line-through'}`}>{e.nombre}</span>
        <span className="block text-xs text-text-secondary">
          {e.roles.length > 0 ? e.roles.join(' · ') : CLASES.find(c => c.valor === e.clase)?.etiqueta}
          {e.sinFicha ? ' · Sin ficha contable' : ' · Con ficha vinculada'}{e.activo ? '' : ' · Archivada'}
        </span>
      </span>
      <button type="button" disabled={ocupada} onClick={() => void alternar()} className={`${BOTON} border border-border text-text-primary hover:bg-surface-hover`}>
        {e.activo ? 'Archivar' : 'Restaurar'}
      </button>
    </li>
  );
}

/**
 * Catálogo de personas y entidades (/wallet/personas): lista cerrada de la que se elige en el formulario, Registros y la bandeja.
 * Solo superadmin y administración. Las personas no se borran: se archivan (los movimientos viejos conservan su etiqueta).
 */
function CatalogoPersonasPage() {
  const { usuario } = useAuth();
  const [verArchivadas, setVerArchivadas] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const permitido = puedeAdministrar(usuario?.rol);
  const catalogo = useCatalogoPersonas(verArchivadas, permitido);
  const q = normalizarBusqueda(busqueda);
  const visibles = useMemo(
    () => catalogo.entidades.filter(e => q === '' || normalizarBusqueda(e.nombre).includes(q)),
    [catalogo.entidades, q],
  );

  if (!permitido) {
    return (
      <div role="status" className="rounded-2xl bg-w-tarjeta p-8 text-center text-sm text-w-texto2">
        <p className="text-lg font-medium text-w-texto">Solo administración puede cambiar esta lista</p>
        <Link to="/wallet/registros" className="mt-3 inline-block font-medium text-w-acento underline">Volver a Registros</Link>
      </div>
    );
  }
  return (
    <section aria-labelledby="titulo-personas" className="max-w-2xl space-y-4">
      <div>
        <h2 id="titulo-personas" className="text-xl font-bold text-text-primary">Personas y entidades</h2>
        <p className="text-sm text-text-secondary">La lista cerrada que se usa para etiquetar movimientos. No se escribe a mano en cada registro: se elige de aquí.</p>
      </div>
      <FormularioAlta onCreada={catalogo.recargar} />
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)} aria-label="Buscar en la lista" placeholder="Buscar en la lista…"
          maxLength={80} className={`${ENTRADA} sm:max-w-xs`}
        />
        <label className="flex min-h-[44px] items-center gap-2 text-sm text-text-primary">
          <input type="checkbox" checked={verArchivadas} onChange={e => setVerArchivadas(e.target.checked)} className="h-4 w-4 accent-brand-600" />
          Ver archivadas
        </label>
      </div>
      {catalogo.cargando && <div aria-busy="true" aria-label="Cargando la lista" className="h-40 animate-pulse rounded-2xl bg-surface-hover" />}
      {catalogo.fallo && (
        <div role="alert" className="rounded-2xl border border-border p-6 text-center text-sm text-text-secondary">
          <p>{mensajeDeFallo(catalogo.fallo.status, catalogo.fallo.error)}</p>
          {catalogo.fallo.status !== 503 && <button type="button" onClick={catalogo.recargar} className={`mt-3 ${BOTON} border border-border text-text-primary`}>Reintentar</button>}
        </div>
      )}
      {!catalogo.cargando && !catalogo.fallo && (visibles.length === 0
        ? <p role="status" className="rounded-2xl border border-border p-6 text-center text-sm text-text-secondary">{catalogo.entidades.length === 0 ? 'Aún no hay personas en la lista.' : 'No hay coincidencias.'}</p>
        : <ul className="divide-y divide-border rounded-2xl border border-border bg-surface">{visibles.map(e => <FilaPersona key={e.id} e={e} onCambio={catalogo.recargar} />)}</ul>)}
    </section>
  );
}

export default CatalogoPersonasPage;
