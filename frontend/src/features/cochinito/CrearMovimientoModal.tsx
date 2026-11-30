import { useEffect, useRef, useState, type ReactNode } from 'react';
import Modal from '../../components/Modal';
import type { Banca } from '@shared/types/index.js';
import { formatearNumero } from '../../lib/formato';
import type { EstadoTasasUsd } from './equivalente-usd';
import EncabezadoMovimiento from './formulario/EncabezadoMovimiento';
import SelectorCategoriaRapido from './formulario/SelectorCategoriaRapido';
import VistaCalculadora from './formulario/VistaCalculadora';
import VistaDetalles from './formulario/VistaDetalles';
import { resumenMonto, type TipoInicial } from './formulario/movimiento-logica';
import { useFormularioMovimiento, type FormularioMovimiento } from './formulario/useFormularioMovimiento';

interface Props {
  bancas: Banca[];
  onClose: () => void;
  /** El movimiento ya se guardó y el modal mostró "Registro creado exitosamente": quien lo abre solo cierra y recarga. */
  onCreado: () => void;
  /** Tasas Binance y BCV ya cargadas por la pantalla (para el equivalente en USD de los montos en Bs). */
  tasasUsd: EstadoTasasUsd;
  /** Cuenta que se deja elegida al abrir (la seleccionada en Inicio o en el detalle de una cuenta). Se ignora si no es una cuenta donde se pueda registrar. */
  bancaInicialId?: string;
  /** Pestaña con la que abre. Por defecto GASTO. */
  tipoInicial?: TipoInicial;
}

/** Fondo y panel: pantalla completa en el celular; en pantallas anchas, un modal centrado. */
const OVERLAY = 'bg-black/50 flex items-stretch justify-center sm:items-center sm:p-4 z-50';
const PANEL = 'bg-surface w-full h-[100dvh] sm:h-[min(92dvh,760px)] sm:max-w-md sm:rounded-2xl shadow-xl flex flex-col overflow-hidden';

const TITULO_VISTA = { calculadora: 'Nuevo registro', categoria: 'Categoría' } as const;

function tituloDe(f: FormularioMovimiento): string {
  if (f.vista !== 'detalles') return TITULO_VISTA[f.vista];
  return resumenMonto(f.tipo, f.bancaActual?.moneda ?? 'USD', f.montoNum, n => formatearNumero(n, 2));
}

/**
 * La calculadora queda SIEMPRE montada (oculta en las otras vistas): así conserva su estado al ir a detalles o a la
 * categoría y volver (un dígito tras "=" sigue reemplazando el resultado en vez de concatenarse).
 */
function CuerpoDelModal({ f }: { f: FormularioMovimiento }) {
  return (
    <>
      <div hidden={f.vista !== 'calculadora'}><VistaCalculadora f={f} /></div>
      {f.vista === 'detalles' && <VistaDetalles f={f} />}
      {f.vista === 'categoria' && f.categoria.tipoCat && (
        <div className="p-4">
          <SelectorCategoriaRapido
            tipo={f.categoria.tipoCat}
            categoriaId={f.categoria.actual?.id ?? null}
            categorias={f.categoria.categorias}
            usuarioId={f.usuarioId}
            onElegir={c => { f.categoria.elegir(c); f.setVista('calculadora'); }}
          />
        </div>
      )}
    </>
  );
}

const BOTON_AVISO = 'rounded-md border border-amber-300 bg-surface px-3 py-1.5 font-medium hover:bg-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400';

/** Aviso ámbar que SE ANUNCIA (assertive) y recibe el foco al aparecer: no pasa inadvertido en pantalla completa. */
function AvisoAmbar({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  return (
    <div ref={ref} tabIndex={-1} role="alert" aria-live="assertive" className="shrink-0 space-y-2 border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 outline-none">
      {children}
    </div>
  );
}

/**
 * Avisos de envíos en duda: (1) un envío de esta apertura quedó en duda (todo congelado: reintentar lo mismo o descartar, con
 * confirmación); (2) al reabrir el modal hay un envío reciente en duda de una apertura anterior (hay que confirmar que se revisó).
 */
function AvisosDeDuda({ f, confirmando, onPedirCierre, onCancelarCierre, onClose }: {
  f: FormularioMovimiento; confirmando: boolean; onPedirCierre: () => void; onCancelarCierre: () => void; onClose: () => void;
}) {
  const [confirmandoLiberar, setConfirmandoLiberar] = useState(false);
  if (confirmando) {
    return (
      <AvisoAmbar>
        <p>{f.textoConfirmarDescarte}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={f.descartarEnDuda} className={BOTON_AVISO}>Sí, descartar</button>
          <button type="button" onClick={onCancelarCierre} className={BOTON_AVISO}>Volver al formulario</button>
        </div>
      </AvisoAmbar>
    );
  }
  if (f.avisoReintento && confirmandoLiberar) {
    return (
      <AvisoAmbar>
        <p>{f.textoConfirmarLiberar}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => { setConfirmandoLiberar(false); f.liberarDuda(); }} className={BOTON_AVISO}>Sí, no se guardó</button>
          <button type="button" onClick={() => setConfirmandoLiberar(false)} className={BOTON_AVISO}>Volver</button>
        </div>
      </AvisoAmbar>
    );
  }
  if (f.avisoReintento) {
    return (
      <AvisoAmbar>
        <p>{f.avisoReintento}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setConfirmandoLiberar(true)} className={BOTON_AVISO}>Ya revisé Registros: no se guardó</button>
          <button type="button" onClick={onPedirCierre} className={BOTON_AVISO}>Descartar y cerrar</button>
        </div>
      </AvisoAmbar>
    );
  }
  if (f.textoDudaPrevia) {
    return (
      <AvisoAmbar>
        <p>{f.textoDudaPrevia}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={f.confirmarRevisado} className={BOTON_AVISO}>Ya revisé, continuar</button>
          <button type="button" onClick={onClose} className={BOTON_AVISO}>Cerrar</button>
        </div>
      </AvisoAmbar>
    );
  }
  return null;
}

/**
 * Modal "+" (Nuevo registro), compartido con la Wallet clásica. Dos vistas como la app: calculadora (monto grande, cuenta,
 * categoría) y detalles (nota, fecha y los campos propios del sistema), más la pantalla de categoría. "Guardar" siempre
 * está activo y valida al pulsar. TOCA DINERO: ver useFormularioMovimiento / enviar-movimiento / movimiento-logica.
 */
function CrearMovimientoModal({ bancas, onClose, onCreado, tasasUsd, bancaInicialId, tipoInicial }: Props) {
  const f = useFormularioMovimiento({ bancas, tasasUsd, bancaInicialId, tipoInicial, onCreado, onClose });
  const [confirmando, setConfirmando] = useState(false);
  // Escape y el botón de la cabecera retroceden una pantalla antes de cerrar todo: no se pierde lo escrito por un toque.
  const volver = () => f.setVista('calculadora');
  // Con un envío en duda, cerrar (X, Escape, "Descartar") pide confirmación: puede haberse registrado.
  const pedirCierre = () => (f.enDuda ? setConfirmando(true) : onClose());
  const cerrar = () => {
    if (confirmando) setConfirmando(false);
    else if (f.vista === 'calculadora') pedirCierre();
    else volver();
  };

  return (
    <Modal onClose={cerrar} ariaLabel="Nuevo registro" bloqueado={f.guardando} overlayClassName={OVERLAY} panelClassName={PANEL}>
      <form
        noValidate
        onSubmit={e => { e.preventDefault(); void f.guardar(); }}
        className="flex min-h-0 flex-1 flex-col"
      >
        <EncabezadoMovimiento
          tipo={f.tipo}
          onTipo={f.cambiarTipo}
          colorHex={f.colorCuenta}
          vista={f.vista}
          titulo={tituloDe(f)}
          guardando={f.guardando}
          congelado={f.bloqueado}
          onCerrar={pedirCierre}
          onVolver={volver}
        />
        {f.error && (
          <div role="alert" className="shrink-0 border-b border-red-200 bg-red-50 px-4 py-3">
            <p className="text-sm text-red-600">{f.error}</p>
          </div>
        )}
        <AvisosDeDuda f={f} confirmando={confirmando} onPedirCierre={pedirCierre} onCancelarCierre={() => setConfirmando(false)} onClose={onClose} />
        <div className="min-h-0 flex-1 overflow-y-auto pb-[max(1rem,env(safe-area-inset-bottom))]">
          <fieldset disabled={f.bloqueado} className="m-0 min-w-0 border-0 p-0">
            <CuerpoDelModal f={f} />
          </fieldset>
        </div>
      </form>
    </Modal>
  );
}

export default CrearMovimientoModal;
