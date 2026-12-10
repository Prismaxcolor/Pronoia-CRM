import { formatearNumero } from '../../../lib/formato';
import ComisionBancariaCampo, { AvisoComisionNoVerificada, AvisoMesaSinComisionBancaria } from '../ComisionBancariaCampo';
import type { FormularioMovimiento } from './useFormularioMovimiento';
import { textoReglaComision } from './movimiento-logica';

const simbolo = (moneda: string): string => (moneda === 'USD' ? '$' : 'Bs ');
const dinero = (n: number, moneda: string): string => `${simbolo(moneda)}${formatearNumero(n, 2)}`;

/**
 * Comisión AUTOMÁTICA de la cuenta (p. ej. Citibank), mostrada ANTES de guardar. Es solo información: el servidor ya la
 * cobra en cada salida y no se puede omitir (D-23; supuesto de negocio a confirmar con Julio, HAL-16).
 */
function AvisoComisionAutomatica({ f }: { f: FormularioMovimiento }) {
  const regla = f.bancaActual?.comisionAuto;
  if (!f.bancaActual || !regla || f.tipo === 'ingreso' || f.mesa.activa) return null;
  const moneda = f.bancaActual.moneda;
  return (
    <div role="status" className="space-y-1 rounded-lg border border-w-borde bg-w-grupo p-3 text-xs text-w-texto2">
      <p>
        Esta cuenta cobra una comisión bancaria automática en cada salida: {textoReglaComision(regla, moneda, n => formatearNumero(n, 2))}.
        No se puede omitir.
      </p>
      {f.comisionAuto && (
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1" aria-label="Resumen de la comisión automática">
          <dt>Comisión de este movimiento</dt>
          <dd className="text-right font-medium tabular-nums text-w-texto">{dinero(f.comisionAuto.comision, moneda)}</dd>
          <dt className="font-medium text-w-texto">Total que sale de la cuenta</dt>
          <dd className="text-right font-semibold tabular-nums text-w-texto">{dinero(f.comisionAuto.total, moneda)}</dd>
        </dl>
      )}
    </div>
  );
}

/** Avisos y pregunta de comisión de la vista de la calculadora: bancaria Sí/No (Bs), verificación pendiente, mesa y automática. */
function BloqueComisiones({ f }: { f: FormularioMovimiento }) {
  return (
    <>
      {f.comisionOfrecida && (
        <ComisionBancariaCampo opcion={f.opcionComision} onCambiar={f.setOpcionComision} plan={f.planComision} monto={f.montoNum} />
      )}
      {f.bloqueoComision && (
        <AvisoComisionNoVerificada mensaje={f.bloqueoComision} enError={f.comision.estado === 'error'} onReintentar={f.comision.reintentar} />
      )}
      {f.avisoMesaSinComision && <AvisoMesaSinComisionBancaria />}
      <AvisoComisionAutomatica f={f} />
    </>
  );
}

export default BloqueComisiones;
