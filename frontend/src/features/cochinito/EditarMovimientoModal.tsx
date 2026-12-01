import { useState } from 'react';
import Modal from '../../components/Modal';
import TextareaAutoCrecimiento from '../../components/TextareaAutoCrecimiento';
import { X } from 'lucide-react';
import { editarMovimiento, type EditarMovimientoInput } from '../../services/transaccion-edicion-service';
import type { Banca, CategoriaWallet, Movimiento } from '@shared/types/index.js';
import CampoLlaveEdicion from '../../components/CampoLlaveEdicion';
import { puedeEditarBanca } from '../usuarios/acceso-bancas';
import SelectorBanca from './SelectorBanca';
import { tieneComision } from './detalle-movimiento';
import FotoMultiplePicker from '../../components/FotoMultiplePicker';
import { useLiberarVistasPrevias } from '../../hooks/use-liberar-vistas-previas';
import { fotoLocalDeFile, fotosLocalDeUrls, subirFotosLocal, type FotoLocal } from '../../lib/foto-picker';
import { filtrarComprobantes } from '../../lib/comprobante-imagen';
import { subirComprobantePago } from '../../services/storage-service';
import CampoMontoConCalculadora from './formulario/CampoMontoConCalculadora';
import { leerMontoCampo, type LecturaCampo } from './formulario/movimiento-logica';
import { comprobantesCambiaron, imagenesEditables, MENSAJE_IMAGENES_BLOQUEADAS } from './comprobantes-edicion';
import { useAuth } from '../../hooks/use-auth-context';
import { obtenerCategorias } from '../../services/categoria-wallet-service';
import CambiarCategoriaModal from './categorias/CambiarCategoriaModal';

interface Props {
  movimiento: Movimiento;
  bancas: readonly Banca[];
  onClose: () => void;
  onGuardado: (movimiento: Movimiento, advertencia?: string) => void;
}

const num = (s: string): number => Number(s.replace(',', '.'));
const ERROR_VACIO = 'Por favor, introduce la cantidad.';
/** Monto escrito: estricto (sin miles, sin notación científica, máx. 2 decimales) y además mayor a 0. Un valor sin tocar pasa tal cual. */
function montoValido(texto: string, original?: string): LecturaCampo {
  const r = leerMontoCampo(texto, original);
  return r.ok && !(r.numero > 0) ? { ok: false, error: 'El monto debe ser mayor a 0.' } : r;
}
const monedaVisible = (moneda: string | undefined): string => (moneda === 'VES' ? 'Bs' : moneda ?? '');
const ETIQUETA_TIPO = { ingreso: 'Ingreso', egreso: 'Egreso', transferencia: 'Transferencia' } as const;

/**
 * Edita un movimiento de banca manual con llave de edición. El tipo no cambia. Los pagos y cobros se editan
 * desde su comprobante (estado de cuenta), no aquí. Si cambia el monto o la banca, el servidor revierte el
 * efecto anterior en las bancas y aplica el nuevo (rechaza si alguna quedaría sin fondos).
 */
function EditarMovimientoModal({ movimiento, bancas, onClose, onGuardado }: Props) {
  const { tienePermiso } = useAuth();
  const esTransferencia = movimiento.tipo === 'transferencia';
  // Una transferencia con mesa de cambio no admite cambios de cuentas ni de montos (se anula y se registra de nuevo).
  // Igual si lleva comisión bancaria: la comisión depende del monto y vive en un cargo aparte.
  const conMesa = movimiento.mesaCambistaId != null;
  const contableBloqueado = conMesa || tieneComision(movimiento);
  const [bancaId, setBancaId] = useState(movimiento.bancaOrigenId);
  const [bancaDestinoId, setBancaDestinoId] = useState(movimiento.bancaDestinoId ?? '');
  const [monto, setMonto] = useState(String(movimiento.monto));
  const [montoDestino, setMontoDestino] = useState(movimiento.montoDestino != null ? String(movimiento.montoDestino) : '');
  const [descripcion, setDescripcion] = useState(movimiento.descripcion);
  const [referencia, setReferencia] = useState(movimiento.referencia);
  const [fecha, setFecha] = useState(movimiento.fecha.slice(0, 10));
  const [llave, setLlave] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [categorias, setCategorias] = useState<CategoriaWallet[] | null>(null);
  const [cargandoCategorias, setCargandoCategorias] = useState(false);
  const [categoriaGuardada, setCategoriaGuardada] = useState<{ id: string | null }>();
  const [comprobantes, setComprobantes] = useState<FotoLocal[]>(() => fotosLocalDeUrls(movimiento.comprobantes ?? []));
  useLiberarVistasPrevias(comprobantes);

  const agregarComprobantes = (files: File[]) => {
    const { validos, errores } = filtrarComprobantes(files, comprobantes.length);
    setError(errores.length > 0 ? errores.join(' ') : null);
    setComprobantes(prev => [...prev, ...validos.map(fotoLocalDeFile)]);
  };
  const quitarComprobante = (idx: number) => setComprobantes(prev => prev.filter((_, i) => i !== idx));

  // Con una cuenta contraria oculta el servidor enmascara los comprobantes: cambiarlos perdería los que no se ven.
  const puedeCambiarImagenes = imagenesEditables(movimiento, bancas.map(b => b.id));
  const origen = bancas.find(b => b.id === bancaId);
  const destino = bancas.find(b => b.id === bancaDestinoId);
  const monedasDistintas = esTransferencia && !!origen && !!destino && origen.moneda !== destino.moneda;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!origen) { setError('Selecciona la banca.'); return; }
    const montoLeido = montoValido(monto, String(movimiento.monto));
    if (!montoLeido.ok) { setError(montoLeido.error); return; }
    if (esTransferencia) {
      if (!destino) { setError('Selecciona la banca destino.'); return; }
      if (destino.id === origen.id) { setError('La banca destino debe ser distinta de la de origen.'); return; }
      const destinoLeido = montoValido(montoDestino, movimiento.montoDestino != null ? String(movimiento.montoDestino) : undefined);
      if (monedasDistintas && !destinoLeido.ok) { setError(destinoLeido.error === ERROR_VACIO ? 'Indica cuánto recibe la banca destino.' : destinoLeido.error); return; }
    }

    const input: EditarMovimientoInput = { llaveEdicion: llave.trim() || undefined };
    if (fecha !== movimiento.fecha.slice(0, 10)) input.fecha = fecha;
    if (descripcion.trim() !== movimiento.descripcion) input.descripcion = descripcion.trim();
    if (referencia.trim() !== movimiento.referencia) input.referencia = referencia.trim();
    if (bancaId !== movimiento.bancaOrigenId) input.bancaId = bancaId;
    if (esTransferencia && bancaDestinoId !== (movimiento.bancaDestinoId ?? '')) input.bancaDestinoId = bancaDestinoId;
    if (num(monto) !== movimiento.monto) input.monto = num(monto);
    if (origen.moneda !== movimiento.moneda) input.moneda = origen.moneda;
    if (esTransferencia && monedasDistintas && num(montoDestino) !== movimiento.montoDestino) input.montoDestino = num(montoDestino);
    // Si cambia una banca o el monto, el servidor necesita también el resto de la parte contable coherente.
    if (input.bancaId || input.bancaDestinoId || input.monto || input.moneda || input.montoDestino !== undefined) {
      input.bancaId = bancaId;
      input.monto = num(monto);
      input.moneda = origen.moneda;
      if (esTransferencia) {
        input.bancaDestinoId = bancaDestinoId;
        input.montoDestino = monedasDistintas ? num(montoDestino) : null;
      }
    }
    const imagenesCambiaron = puedeCambiarImagenes && comprobantesCambiaron(movimiento.comprobantes ?? [], comprobantes);
    if (!imagenesCambiaron && Object.keys(input).filter(k => k !== 'llaveEdicion').length === 0) { setError('No hay cambios que guardar.'); return; }

    setGuardando(true);
    if (imagenesCambiaron) {
      // Quitar todas manda una lista vacía: el movimiento queda sin imagen. El archivo anterior no se borra del almacenamiento, solo se desvincula.
      const urls = await subirFotosLocal(comprobantes, subirComprobantePago);
      if (!urls) {
        setGuardando(false);
        setError('No se pudo subir la imagen. Prueba de nuevo o guarda sin cambiarla.');
        return;
      }
      input.comprobantes = urls;
    }
    const result = await editarMovimiento(movimiento.id, input);
    setGuardando(false);
    if ('error' in result) { setError(result.error); return; }
    onGuardado(result.movimiento, result.advertencia);
  };

  const inputClass = 'w-full px-3 py-2.5 bg-surface-alt border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent';
  const labelClass = 'block text-xs font-medium text-text-secondary mb-1';
  const categoriaActual = categoriaGuardada ? categoriaGuardada.id : movimiento.categoriaId ?? null;
  const cerrar = () => {
    if (categoriaGuardada) onGuardado({ ...movimiento, categoriaId: categoriaActual });
    else onClose();
  };
  const abrirCategorias = async () => {
    setCargandoCategorias(true);
    setError(null);
    const r = await obtenerCategorias();
    setCargandoCategorias(false);
    if ('error' in r) { setError(r.error); return; }
    setCategorias(r.categorias);
  };

  if (categorias) {
    return <CambiarCategoriaModal
      movimiento={{ ...movimiento, categoriaId: categoriaActual }}
      categorias={categorias}
      indice={new Map(categorias.map(c => [c.id, c]))}
      onClose={() => setCategorias(null)}
      onGuardado={id => { setCategoriaGuardada({ id }); setCategorias(null); }}
    />;
  }

  return (
    <Modal onClose={cerrar} bloqueado={guardando} ancho="max-w-md">
      <div className="flex items-center justify-between p-5 border-b border-border sticky top-0 bg-surface z-10">
        <h2 className="text-lg font-bold text-text-primary">Editar {ETIQUETA_TIPO[movimiento.tipo].toLowerCase()}</h2>
        <button type="button" onClick={cerrar} aria-label="Cerrar" className="text-text-muted hover:text-text-primary transition-colors"><X size={20} /></button>
      </div>

      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        {!esTransferencia && tienePermiso('cochinito', 'editar') && (
          <div className="flex items-center gap-2">
            <button type="button" onClick={abrirCategorias} disabled={guardando || cargandoCategorias}
              className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-surface-alt">
              {cargandoCategorias ? 'Cargando categorías…' : 'Cambiar categoría'}
            </button>
            {categoriaGuardada && <span role="status" className="text-xs text-text-secondary">Categoría guardada</span>}
          </div>
        )}
        {contableBloqueado ? (
          <p className="rounded-lg border border-border bg-surface-alt p-3 text-xs text-text-secondary">
            {conMesa
              ? 'Esta transferencia usa una mesa de cambio: sus cuentas y montos no se pueden cambiar. Si hay un error, anúlala y regístrala de nuevo. Aquí puedes editar la fecha, la referencia y el concepto.'
              : 'Este movimiento lleva comisión bancaria: sus cuentas y montos no se pueden cambiar. Si hay un error, anúlalo (se anula también su comisión) y regístralo de nuevo. Aquí puedes editar la referencia y el concepto.'}
          </p>
        ) : (
          <>
        <div>
          <label className={labelClass}>{esTransferencia ? 'Banca origen' : movimiento.tipo === 'ingreso' ? 'Banca que recibe' : 'Banca de la que sale'}</label>
          <SelectorBanca
            bancas={bancas.filter(b => b.id === movimiento.bancaOrigenId || (!b.archivada && puedeEditarBanca(b)))}
            valor={bancaId}
            conSaldo={false}
            ariaLabel="Cuenta o caja de origen"
            onChange={setBancaId}
          />
        </div>

        {esTransferencia && (
          <div>
            <label className={labelClass}>Banca destino</label>
            <SelectorBanca
              bancas={bancas.filter(b => b.id !== bancaId && (b.id === movimiento.bancaDestinoId || (!b.archivada && puedeEditarBanca(b))))}
              valor={bancaDestinoId}
              conSaldo={false}
              titulo="Elegir cuenta o caja de destino"
              placeholder="Selecciona banca…"
              ariaLabel="Cuenta o caja de destino"
              onChange={setBancaDestinoId}
            />
          </div>
        )}

        <div className={monedasDistintas ? 'grid grid-cols-2 gap-3' : ''}>
          <CampoMontoConCalculadora
            valor={monto}
            onChange={setMonto}
            etiqueta={`Monto ${origen ? `(${origen.moneda})` : ''}`.trim()}
            moneda={monedaVisible(origen?.moneda)}
            claseEntrada={inputClass}
            claseEtiqueta={labelClass}
          />
          {monedasDistintas && (
            <CampoMontoConCalculadora
              valor={montoDestino}
              onChange={setMontoDestino}
              etiqueta={`Recibe destino (${destino?.moneda})`}
              moneda={monedaVisible(destino?.moneda)}
              claseEntrada={inputClass}
              claseEtiqueta={labelClass}
            />
          )}
        </div>
          </>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>Fecha</label>
            <input type="date" value={fecha} onChange={e => setFecha(e.target.value)} className={inputClass} required />
          </div>
          <div>
            <label className={labelClass}>Referencia</label>
            <input type="text" value={referencia} onChange={e => setReferencia(e.target.value)} maxLength={50} className={inputClass} />
          </div>
        </div>

        <div>
          <label className={labelClass}>Concepto</label>
          <TextareaAutoCrecimiento unaLinea value={descripcion} onChange={e => setDescripcion(e.target.value)} maxLength={200} className={inputClass} />
        </div>

        {puedeCambiarImagenes ? (
          <FotoMultiplePicker
            fotos={comprobantes}
            onAgregar={agregarComprobantes}
            onQuitar={quitarComprobante}
            label="Imagen del comprobante (opcional)"
          />
        ) : (
          <p className="rounded-lg border border-border bg-surface-alt p-3 text-xs text-text-secondary">{MENSAJE_IMAGENES_BLOQUEADAS}</p>
        )}

        <CampoLlaveEdicion entidadTipo="movimiento_banca" entidadId={movimiento.id} valor={llave} onChange={setLlave}
          registro={{ autorId: movimiento.registradoPor, creadoEn: movimiento.creadoEn }} />

        {error && <div className="bg-red-50 border border-red-200 rounded-lg p-3"><p className="text-red-600 text-sm">{error}</p></div>}

        <div className="flex gap-3 pt-2">
          <button type="button" onClick={cerrar} className="flex-1 py-2.5 border border-border rounded-lg text-sm font-medium text-text-secondary hover:bg-surface-hover transition-colors">Cancelar</button>
          <button type="submit" disabled={guardando} className="flex-1 py-2.5 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition-colors disabled:opacity-50">
            {guardando ? 'Guardando...' : 'Guardar cambios'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default EditarMovimientoModal;
