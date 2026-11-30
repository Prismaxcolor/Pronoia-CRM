import { useEffect, useState } from 'react';
import { History, Pencil, Plus, Archive } from 'lucide-react';
import type { Inversion, ValoracionInversion } from '@shared/types/panorama.js';
import { Insignia, useConfirm } from '../../../components/ui';
import { formatearFechaNegocio, hoyNegocio } from '../../../lib/fecha-negocio';
import { useSoloEnLinea } from '../../../lib/offline/solo-en-linea';
import { archivarInversion, obtenerHistorialInversion, type DatosInversiones } from '../../../services/panorama-service';
import { MONTO_OCULTO, formatearMonto } from '../wallet-grupos';
import BloquePanorama, { Aviso } from './BloquePanorama';
import FormularioInversion from './FormularioInversion';
import { DIAS_INVERSION_DESACTUALIZADA } from './panorama-config';
import { diasDesde, estaDesactualizada, resumirInversiones } from './panorama-inversiones';
import { PERMISO_INVERSIONES, type FuncionPermiso } from './panorama-permisos';
import type { EstadoCarga } from './usePanoramaDatos';

const BOTON_ICONO = 'rounded-full p-2 text-w-texto2 hover:bg-w-grupo focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento disabled:cursor-not-allowed disabled:opacity-40';

type Edicion = { tipo: 'cerrado' } | { tipo: 'nueva' } | { tipo: 'editar'; inversion: Inversion };

function Historial({ id }: { id: string }) {
  const [estado, setEstado] = useState<{ cargando: true } | { error: string } | { filas: ValoracionInversion[] }>({ cargando: true });
  useEffect(() => {
    let vigente = true;
    obtenerHistorialInversion(id)
      .then(filas => { if (vigente) setEstado({ filas }); })
      .catch((e: unknown) => { if (vigente) setEstado({ error: e instanceof Error ? e.message : 'No se pudo cargar el historial.' }); });
    return () => { vigente = false; };
  }, [id]);
  if ('cargando' in estado) return <p className="py-2 text-xs text-w-texto2">Cargando historial…</p>;
  if ('error' in estado) return <p role="alert" className="py-2 text-xs text-w-negativo">{estado.error}</p>;
  return (
    <ul aria-label="Historial de valoraciones" className="mt-2 space-y-1 border-t border-w-borde pt-2 text-xs text-w-texto2">
      {estado.filas.map(v => (
        <li key={v.id} className="flex justify-between gap-2"><span>{formatearFechaNegocio(v.fechaValoracion)}</span><span className="tabular-nums">{formatearMonto(v.valorUsd, 'USD')}</span></li>
      ))}
    </ul>
  );
}

interface FilaProps {
  inv: Inversion;
  ocultar: boolean;
  hoy: string;
  puedeEditar: boolean;
  puedeArchivar: boolean;
  onEditar: () => void;
  onArchivada: () => void;
}

function FilaInversion({ inv, ocultar, hoy, puedeEditar, puedeArchivar, onEditar, onArchivada }: FilaProps) {
  const confirmar = useConfirm();
  const enLinea = useSoloEnLinea();
  const [verHistorial, setVerHistorial] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const viejo = estaDesactualizada(inv, hoy);

  async function archivar() {
    const ok = await confirmar({ titulo: 'Archivar inversión', mensaje: `¿Archivar "${inv.nombre}"? Dejará de sumar en el Panorama; su historial se conserva.`, confirmarLabel: 'Archivar', variante: 'warning' });
    if (!ok) return;
    try { await archivarInversion(inv.id); onArchivada(); } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo archivar.'); }
  }

  return (
    <li className="py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-w-texto">{inv.nombre} <span className="text-xs font-normal text-w-texto2">· {inv.tipoActivo}</span></p>
          <p className="text-xs text-w-texto2">
            Valorado el {formatearFechaNegocio(inv.fechaValoracion)}
            {' '}{viejo && <Insignia tono="aviso" forma="cuadrada" title={`Hace ${diasDesde(inv.fechaValoracion, hoy)} días`}>Sin actualizar hace más de {DIAS_INVERSION_DESACTUALIZADA} días</Insignia>}
          </p>
          {inv.nota && <p className="truncate text-xs text-w-texto2">{inv.nota}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className="mr-2 text-sm font-semibold tabular-nums text-w-texto">{ocultar ? MONTO_OCULTO : formatearMonto(inv.valorUsd, 'USD')}</span>
          <button type="button" className={BOTON_ICONO} onClick={() => setVerHistorial(v => !v)} aria-expanded={verHistorial} aria-label={`Historial de ${inv.nombre}`}><History size={16} aria-hidden="true" /></button>
          {puedeEditar && <button type="button" className={BOTON_ICONO} onClick={onEditar} {...enLinea.props(false, 'Actualizar valor')} aria-label={`Actualizar valor de ${inv.nombre}`}><Pencil size={16} aria-hidden="true" /></button>}
          {puedeArchivar && <button type="button" className={BOTON_ICONO} onClick={archivar} {...enLinea.props(false, 'Archivar')} aria-label={`Archivar ${inv.nombre}`}><Archive size={16} aria-hidden="true" /></button>}
        </div>
      </div>
      {error && <p role="alert" className="mt-1 text-xs text-w-negativo">{error}</p>}
      {verHistorial && !ocultar && <Historial id={inv.id} />}
    </li>
  );
}

interface Props {
  inversiones: EstadoCarga<DatosInversiones>;
  ocultar: boolean;
  tienePermiso: FuncionPermiso;
}

/** Inversiones con valor manual en USD (bitcoin, oro, XRP...). Si la tabla aún no existe lo dice, sin romper la página. */
export default function SeccionInversiones({ inversiones, ocultar, tienePermiso }: Props) {
  const [edicion, setEdicion] = useState<Edicion>({ tipo: 'cerrado' });
  const puede = (k: keyof typeof PERMISO_INVERSIONES) => tienePermiso(PERMISO_INVERSIONES[k].recurso, PERMISO_INVERSIONES[k].accion);
  const enLinea = useSoloEnLinea();
  const hoy = hoyNegocio();
  const guardada = () => { setEdicion({ tipo: 'cerrado' }); inversiones.recargar(); };

  return (
    <BloquePanorama
      titulo="Inversiones"
      queEstasViendo="Lo ahorrado en bitcoin, oro, XRP u otros activos. Son valores escritos a mano en USD con su fecha de valoración; no son precios de mercado."
      estado={inversiones}
    >
      {dato => {
        if (dato.sinMigracion) return <Aviso>Falta aplicar la migración de inversiones (docs/migration_inversiones.sql). Mientras tanto esta sección no puede guardar ni mostrar nada.</Aviso>;
        const r = resumirInversiones(dato.inversiones, hoy);
        return (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-w-tarjeta p-4">
              <div>
                <p className="text-xs text-w-texto2">Total invertido (valor manual)</p>
                <p className="text-2xl font-bold tabular-nums text-w-texto">{ocultar ? MONTO_OCULTO : formatearMonto(r.totalUsd, 'USD')}</p>
              </div>
              {puede('crear') && edicion.tipo === 'cerrado' && (
                <button type="button" onClick={() => setEdicion({ tipo: 'nueva' })} {...enLinea.props()} className="flex items-center gap-1.5 rounded-lg bg-w-acento px-3 py-2 text-sm font-medium text-w-sobre-acento focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento disabled:opacity-50">
                  <Plus size={16} aria-hidden="true" /> Nueva inversión
                </button>
              )}
            </div>
            {r.desactualizadas > 0 && <Aviso>{r.desactualizadas} {r.desactualizadas === 1 ? 'inversión lleva' : 'inversiones llevan'} más de {DIAS_INVERSION_DESACTUALIZADA} días sin actualizar su valor.</Aviso>}
            {edicion.tipo !== 'cerrado' && (
              <FormularioInversion inversion={edicion.tipo === 'editar' ? edicion.inversion : null} onGuardada={guardada} onCancelar={() => setEdicion({ tipo: 'cerrado' })} />
            )}
            {dato.inversiones.length === 0 ? <p className="text-sm text-w-texto2">Aún no hay inversiones registradas.</p> : (
              <ul className="divide-y divide-w-borde rounded-2xl bg-w-tarjeta px-4" aria-label="Lista de inversiones">
                {dato.inversiones.map(i => (
                  <FilaInversion
                    key={i.id} inv={i} ocultar={ocultar} hoy={hoy}
                    puedeEditar={puede('editar')} puedeArchivar={puede('archivar')}
                    onEditar={() => setEdicion({ tipo: 'editar', inversion: i })} onArchivada={inversiones.recargar}
                  />
                ))}
              </ul>
            )}
          </div>
        );
      }}
    </BloquePanorama>
  );
}
