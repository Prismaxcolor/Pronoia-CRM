import { useMemo, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { CategoriaWallet, Movimiento } from '@shared/types/index.js';
import { MAX_LARGO_MOTIVO_MASIVO, MAX_LARGO_NOTA_MASIVA } from '@shared/types/movimientos-masivo.js';
import Modal from '../../../components/Modal';
import SelectorCategoria from '../../cochinito/categorias/SelectorCategoria';
import { ELECCION_VACIA, categoriaIdDeEleccion, mensajeEleccion } from '../../cochinito/categorias/categorias-logica';
import { anularMasivo, cambiarCategoriaMasiva, cambiarNotaMasiva } from '../../../services/movimientos-masivo-service';
import InformeLoteMasivo from './InformeLoteMasivo';
import { TAMANO_LOTE_ANULAR, TAMANO_LOTE_CATEGORIA, resumenAnulacion, textoAvisosPorGrupo, textoConteo } from './registros-seleccion-multiple';
import { useEjecutarLote } from './useEjecutarLote';

const CLASE_BOTON = 'flex-1 rounded-lg py-2.5 text-sm font-medium disabled:opacity-50';
const CLASE_CANCELAR = `${CLASE_BOTON} border border-border text-text-secondary hover:bg-surface-hover`;
const AVISO_LISTA_CAMBIO = 'La lista cambió mientras este diálogo estaba abierto. Lo que ves aquí es la selección de cuando lo abriste. Ciérralo y vuelve a abrirlo para trabajar con la selección actual.';

interface Comun {
  /** Movimientos CONGELADOS al abrir el diálogo: el resumen y el envío usan exactamente esta lista. */
  movimientos: readonly Movimiento[];
  /** La lista viva ya no coincide con la congelada: se avisa y no se deja confirmar. */
  listaCambio: boolean;
  ocultarCantidades: boolean;
  onCerrar: () => void;
  /** El lote se hizo (total o parcial): quien abre recarga la lista y sale de la selección. */
  onHecho: () => void;
  /** Se cierra con una parte ya aplicada (el envío se detuvo a medias): recargar y sacar de la selección los aplicados. */
  onParcial: (idsAplicados: readonly string[]) => void;
}

function Marco({ titulo, bloqueado, onCerrar, children }: { titulo: string; bloqueado: boolean; onCerrar: () => void; children: ReactNode }) {
  return (
    <Modal onClose={onCerrar} bloqueado={bloqueado} ariaLabel={titulo} panelClassName="bg-surface rounded-2xl shadow-xl w-full max-w-sm">
      <div className="flex items-center justify-between border-b border-border p-5">
        <h2 className="text-lg font-bold text-text-primary">{titulo}</h2>
        <button type="button" onClick={onCerrar} disabled={bloqueado} aria-label="Cerrar" className="rounded text-text-muted hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"><X size={20} /></button>
      </div>
      {children}
    </Modal>
  );
}

function Estado({ listaCambio, error, progreso, parcial, avisos }: { listaCambio: boolean; error: string | null; progreso: { hechos: number; total: number } | null; parcial: boolean; avisos: string | null }) {
  return (
    <>
      {listaCambio && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">{AVISO_LISTA_CAMBIO}</p>}
      {avisos && <p className="text-xs text-text-muted">{avisos}</p>}
      {parcial && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">Una parte de los registros ya se procesó. Para no mezclar envíos no se puede cambiar el contenido: reintenta o cierra (al cerrar se actualiza la lista).</p>}
      {progreso && progreso.total > 1 && <p role="status" className="text-sm text-text-secondary">Procesando grupo {Math.min(progreso.hechos + 1, progreso.total)} de {progreso.total}…</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </>
  );
}

function Pie({ onCerrar, guardando, etiqueta, habilitado, peligro, onEnviar }: {
  onCerrar: () => void; guardando: boolean; etiqueta: string; habilitado: boolean; peligro?: boolean; onEnviar: () => void;
}) {
  return (
    <div className="flex gap-3">
      <button type="button" onClick={onCerrar} disabled={guardando} className={CLASE_CANCELAR}>Cancelar</button>
      <button type="button" onClick={onEnviar} disabled={guardando || !habilitado} className={`${CLASE_BOTON} text-white ${peligro ? 'bg-red-600 hover:bg-red-700' : 'bg-brand-600 hover:bg-brand-700'}`}>
        {guardando ? 'Procesando…' : etiqueta}
      </button>
    </div>
  );
}

const mapaPorId = (movs: readonly Movimiento[]): ReadonlyMap<string, Movimiento> => new Map(movs.map(m => [m.id, m]));

/** Cambia la categoría de varios ingresos o varios egresos. No toca montos ni saldos. */
export function DialogoCategoriaMasiva({ movimientos, listaCambio, ocultarCantidades, onCerrar, onHecho, onParcial, categorias, tipo }: Comun & { categorias: readonly CategoriaWallet[]; tipo: 'ingreso' | 'egreso' }) {
  const [eleccion, setEleccion] = useState(ELECCION_VACIA);
  const [aviso, setAviso] = useState<string | null>(null);
  const categoriaId = categoriaIdDeEleccion(eleccion);
  const lote = useEjecutarLote({
    operacion: 'categoria', movimientos, dato: String(categoriaId), tamano: TAMANO_LOTE_CATEGORIA,
    ejecutar: (ids, id) => cambiarCategoriaMasiva({ clientRequestId: id, ids: [...ids], categoriaId }),
  });
  const cerrar = () => (lote.idsAplicados.length > 0 ? onParcial(lote.idsAplicados) : onCerrar());
  const mapa = useMemo(() => mapaPorId(movimientos), [movimientos]);
  if (lote.informe) return <Marco titulo="Cambiar categoría" bloqueado={false} onCerrar={onHecho}><InformeLoteMasivo informe={lote.informe} movimientos={mapa} verbo="cambió la categoría de" ocultarCantidades={ocultarCantidades} onListo={onHecho} /></Marco>;
  const enviar = () => { const falta = mensajeEleccion(eleccion); if (falta) setAviso(falta); else { setAviso(null); void lote.enviar(); } };
  return (
    <Marco titulo="Cambiar categoría" bloqueado={lote.guardando} onCerrar={cerrar}>
      <fieldset disabled={lote.parcial} className="m-0 min-w-0 space-y-4 border-0 p-5 pb-4">
        <p className="text-sm text-text-secondary">Se cambiará la categoría de {textoConteo(movimientos.length)}.</p>
        <SelectorCategoria tipo={tipo} categorias={categorias} valor={eleccion} onChange={e => { setEleccion(e); setAviso(null); }} error={aviso} />
        <p className="text-xs text-text-muted">Cambiar la categoría no modifica montos ni saldos.</p>
        <Estado listaCambio={listaCambio} error={lote.error} progreso={lote.progreso} parcial={lote.parcial} avisos={textoAvisosPorGrupo(movimientos.length, TAMANO_LOTE_CATEGORIA)} />
      </fieldset>
      <div className="px-5 pb-5">
        <Pie onCerrar={cerrar} guardando={lote.guardando} etiqueta="Guardar" habilitado={!listaCambio} onEnviar={enviar} />
      </div>
    </Marco>
  );
}

/** Reemplaza la nota (concepto) de varios registros. Solo superadmin. */
export function DialogoNotaMasiva({ movimientos, listaCambio, ocultarCantidades, onCerrar, onHecho, onParcial }: Comun) {
  const [nota, setNota] = useState('');
  const limpia = nota.trim();
  const lote = useEjecutarLote({
    operacion: 'nota', movimientos, dato: limpia, tamano: TAMANO_LOTE_ANULAR,
    ejecutar: (ids, id) => cambiarNotaMasiva({ clientRequestId: id, ids: [...ids], nota: limpia }),
  });
  const cerrar = () => (lote.idsAplicados.length > 0 ? onParcial(lote.idsAplicados) : onCerrar());
  const mapa = useMemo(() => mapaPorId(movimientos), [movimientos]);
  if (lote.informe) return <Marco titulo="Nota" bloqueado={false} onCerrar={onHecho}><InformeLoteMasivo informe={lote.informe} movimientos={mapa} verbo="cambió la nota de" ocultarCantidades={ocultarCantidades} onListo={onHecho} /></Marco>;
  return (
    <Marco titulo="Nota" bloqueado={lote.guardando} onCerrar={cerrar}>
      <fieldset disabled={lote.parcial} className="m-0 min-w-0 space-y-4 border-0 p-5 pb-4">
        <label className="block text-sm text-text-secondary">
          Nota para {textoConteo(movimientos.length)}
          <textarea value={nota} onChange={e => setNota(e.target.value)} maxLength={MAX_LARGO_NOTA_MASIVA} rows={3} className="mt-1 w-full rounded-lg border border-border bg-surface p-2 text-sm text-text-primary" />
        </label>
        <p className="text-xs text-text-muted">Reemplaza la nota (concepto) que tenía cada registro; el cambio queda en el historial de cada uno. No toca montos ni saldos.</p>
        <Estado listaCambio={listaCambio} error={lote.error} progreso={lote.progreso} parcial={lote.parcial} avisos={textoAvisosPorGrupo(movimientos.length, TAMANO_LOTE_ANULAR)} />
      </fieldset>
      <div className="px-5 pb-5">
        <Pie onCerrar={cerrar} guardando={lote.guardando} etiqueta="Guardar nota" habilitado={limpia.length > 0 && !listaCambio} onEnviar={() => void lote.enviar()} />
      </div>
    </Marco>
  );
}

/** Anula varios registros con un motivo común. Nunca se borra: queda marcado como anulado. Solo superadmin. */
export function DialogoAnularMasivo({ movimientos, listaCambio, ocultarCantidades, onCerrar, onHecho, onParcial }: Comun) {
  const [motivo, setMotivo] = useState('');
  const limpio = motivo.trim();
  const lote = useEjecutarLote({
    operacion: 'anular', movimientos, dato: limpio, tamano: TAMANO_LOTE_ANULAR,
    ejecutar: (ids, id) => anularMasivo({ clientRequestId: id, ids: [...ids], motivo: limpio }),
  });
  const cerrar = () => (lote.idsAplicados.length > 0 ? onParcial(lote.idsAplicados) : onCerrar());
  const mapa = useMemo(() => mapaPorId(movimientos), [movimientos]);
  if (lote.informe) return <Marco titulo="Anular registros" bloqueado={false} onCerrar={onHecho}><InformeLoteMasivo informe={lote.informe} movimientos={mapa} verbo="anuló" ocultarCantidades={ocultarCantidades} onListo={onHecho} /></Marco>;
  return (
    <Marco titulo="Anular registros" bloqueado={lote.guardando} onCerrar={cerrar}>
      <fieldset disabled={lote.parcial} className="m-0 min-w-0 space-y-4 border-0 p-5 pb-4">
        <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-900">{resumenAnulacion(movimientos, ocultarCantidades)}</p>
        <label className="block text-sm text-text-secondary">
          Motivo (obligatorio)
          <textarea value={motivo} onChange={e => setMotivo(e.target.value)} maxLength={MAX_LARGO_MOTIVO_MASIVO} rows={2} placeholder="Ej: Registrados por error" className="mt-1 w-full rounded-lg border border-border bg-surface p-2 text-sm text-text-primary" />
        </label>
        <p className="text-xs text-text-muted">
          Los registros no se borran: quedan marcados como anulados con este motivo y el saldo de las cuentas se corrige. Se rechaza el registro que dejaría una cuenta sin fondos; los demás sí se anulan y verás el detalle al terminar.
        </p>
        <Estado listaCambio={listaCambio} error={lote.error} progreso={lote.progreso} parcial={lote.parcial} avisos={textoAvisosPorGrupo(movimientos.length, TAMANO_LOTE_ANULAR)} />
      </fieldset>
      <div className="px-5 pb-5">
        <Pie onCerrar={cerrar} guardando={lote.guardando} etiqueta={`Anular ${textoConteo(movimientos.length)}`} habilitado={limpio.length > 0 && !listaCambio} peligro onEnviar={() => void lote.enviar()} />
      </div>
    </Marco>
  );
}
