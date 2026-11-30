import { useEffect, useRef } from 'react';
import { ChevronRight } from 'lucide-react';
import { colorTextoSobre, etiquetaCategoria, AVISO_SIN_CATEGORIAS } from '../categorias/categorias-logica';
import EquivalenteUsd from '../EquivalenteUsd';
import SelectorBanca from '../SelectorBanca';
import { formatearNumero } from '../../../lib/formato';
import BloqueComisiones from './AvisosComision';
import CalculadoraMonto from './CalculadoraMonto';
import type { FormularioMovimiento } from './useFormularioMovimiento';
import { textoCantidadObjetivo } from './movimiento-logica';

const ETIQUETA = 'mb-1 block text-xs font-medium text-w-texto2';
const SIN_CUENTAS = 'No hay cuentas donde puedas registrar. Solo se ofrecen las cuentas con permiso de edición y que no estén archivadas: pide acceso a un administrador o desarchiva la cuenta.';
const SIGNO: Readonly<Record<string, string>> = { egreso: '－', ingreso: '＋', transferencia: '' };

/** Código de moneda que se ve junto al monto: el sistema dice "Bs", no "VES". */
const monedaVisible = (moneda: string): string => (moneda === 'VES' ? 'Bs' : moneda);

function BotonCategoria({ f }: { f: FormularioMovimiento }) {
  const { categoria } = f;
  const detalle = categoria.actual ? etiquetaCategoria(categoria.actual.id, categoria.indice) : null;
  const sinOpciones = !categoria.mostrar;
  const texto = categoria.cargando ? 'Cargando categorías…' : sinOpciones ? AVISO_SIN_CATEGORIAS : detalle?.nombre ?? 'Selecciona la categoría';
  return (
    <div>
      <span className={ETIQUETA}>Categoría (obligatoria)</span>
      <button
        type="button"
        disabled={sinOpciones}
        onClick={() => f.setVista('categoria')}
        aria-haspopup="dialog"
        aria-describedby={categoria.error ? 'error-categoria' : undefined}
        className={`flex w-full items-center gap-2 rounded-lg border bg-w-grupo px-3 py-2.5 text-left text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento disabled:opacity-60 ${categoria.error ? 'border-w-negativo' : 'border-w-borde'}`}
      >
        {detalle && (
          <span aria-hidden="true" className="h-6 w-6 shrink-0 rounded-full" style={{ backgroundColor: detalle.color, color: colorTextoSobre(detalle.color) }} />
        )}
        <span className={`min-w-0 flex-1 break-words ${detalle ? 'text-w-texto' : 'text-w-texto2'}`}>{texto}</span>
        <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-w-texto2" />
      </button>
      {categoria.error && <p id="error-categoria" role="alert" className="mt-1 text-xs text-w-negativo">{categoria.error}</p>}
    </div>
  );
}

function SelectoresDeCuenta({ f }: { f: FormularioMovimiento }) {
  const esTransferencia = f.tipo === 'transferencia';
  return (
    <>
      <div>
        <span className={ETIQUETA}>{esTransferencia ? 'De la cuenta' : 'Cuenta'}</span>
        <SelectorBanca
          bancas={f.bancas}
          valor={f.bancaId}
          ariaLabel={esTransferencia ? 'De la cuenta' : 'Cuenta'}
          placeholder="Selecciona la cuenta"
          saldoOculto={f.ocultarSaldoDe}
          mensajeVacio={SIN_CUENTAS}
          onChange={f.elegirCuenta}
        />
      </div>
      {esTransferencia ? (
        <div>
          <span className={ETIQUETA}>A la cuenta</span>
          <SelectorBanca
            bancas={f.bancasDestino}
            valor={f.bancaDestinoId}
            titulo="Elegir cuenta o caja de destino"
            ariaLabel="A la cuenta"
            placeholder="Selecciona la cuenta de destino"
            saldoOculto={f.ocultarSaldoDe}
            mensajeVacio={SIN_CUENTAS}
            onChange={f.elegirDestino}
          />
        </div>
      ) : (
        <BotonCategoria f={f} />
      )}
    </>
  );
}

/** Franja "Cantidad objetivo ≈ …" (FRM-14): resumen de lo que llega a la cuenta destino; tocarla abre la tasa y el monto editable. */
function FranjaCantidadObjetivo({ f }: { f: FormularioMovimiento }) {
  if (!f.monedasDistintas || !f.bancaDestino) return null;
  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={() => f.setVista('detalles')}
        className="flex w-full items-center justify-between gap-2 rounded-lg bg-w-grupo px-3 py-2 text-left text-sm text-w-texto focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento"
      >
        <span className="font-medium">{textoCantidadObjetivo(f.bancaDestino.moneda, f.destino.numero, n => formatearNumero(n, 2))}</span>
        <span className="text-xs text-w-acento">Ajustar tasa o monto</span>
      </button>
      {/* Estos avisos también se ven aquí, antes de guardar (Guardar está en la barra y los detalles pueden no abrirse). */}
      {f.destino.recalculado && <p role="status" className="text-xs text-amber-800">El monto de origen cambió: el monto que llega se recalculó con la tasa. Revísalo.</p>}
      {f.destino.avisoTasa && <p role="status" className="text-xs text-amber-800">{f.destino.avisoTasa}</p>}
    </div>
  );
}

function AvisosDelMonto({ f }: { f: FormularioMovimiento }) {
  const cuenta = f.bancaActual;
  const excede = f.tipo !== 'ingreso' && !!cuenta && (f.montoNum > cuenta.saldo || (f.comisionAuto?.total ?? 0) > cuenta.saldo);
  return (
    <>
      {excede && <p className="text-xs text-w-negativo" role="status">Excede el saldo disponible{f.comisionAuto ? ' (monto más comisión)' : ''}</p>}
      {cuenta?.moneda === 'VES' && <EquivalenteUsd montoBs={f.montoNum} estado={f.tasasUsd} />}
    </>
  );
}

/** Vista 1 del modal "+": cuenta, categoría (o cuenta destino), avisos de monto y comisión, y la calculadora con el monto grande. */
function VistaCalculadora({ f }: { f: FormularioMovimiento }) {
  const moneda = f.bancaActual?.moneda ?? 'USD';
  const oscuro = f.colorCuenta !== null && colorTextoSobre(f.colorCuenta) === '#FFFFFF';
  const calculadora = useRef<HTMLDivElement>(null);
  // Con teclado físico se puede teclear el monto desde el principio: el foco entra al teclado de la calculadora.
  useEffect(() => { calculadora.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true }); }, []);
  return (
    <div className="space-y-3 p-4">
      <SelectoresDeCuenta f={f} />
      <button
        type="button"
        onClick={() => f.setVista('detalles')}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-w-borde bg-w-grupo px-3 py-2.5 text-left text-sm text-w-texto focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento"
      >
        <span>Descripción y comprobantes</span>
        <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-w-texto2" />
      </button>
      <FranjaCantidadObjetivo f={f} />
      <BloqueComisiones f={f} />
      <div className="flex items-start gap-2">
        <span aria-hidden="true" className="w-6 shrink-0 pt-7 text-center text-2xl text-w-texto2">{SIGNO[f.tipo]}</span>
        <div ref={calculadora} className="min-w-0 flex-1">
          <CalculadoraMonto
            valor={f.montoTexto}
            onCambio={valor => f.setMontoTexto(valor)}
            moneda={monedaVisible(moneda)}
            colorAcento={oscuro && f.colorCuenta ? f.colorCuenta : undefined}
            deshabilitado={f.guardando}
          />
        </div>
      </div>
      <AvisosDelMonto f={f} />
    </div>
  );
}

export default VistaCalculadora;
