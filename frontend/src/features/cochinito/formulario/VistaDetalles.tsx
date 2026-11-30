import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import TextareaAutoCrecimiento from '../../../components/TextareaAutoCrecimiento';
import SeleccionarEntidadModal from '../../../components/SeleccionarEntidadModal';
import FotoMultiplePicker from '../../../components/FotoMultiplePicker';
import { hoyNegocio } from '../../../lib/fecha-negocio';
import EquivalenteUsd from '../EquivalenteUsd';
import MesaCambioCampos from '../MesaCambioCampos';
import { FUENTES_TASA } from './useMontoDestino';
import { avisoFechaFutura } from './movimiento-logica';
import CampoPersona from './CampoPersona';
import type { FormularioMovimiento } from './useFormularioMovimiento';

const ENTRADA = 'w-full px-3 py-2.5 bg-w-grupo border border-w-borde rounded-lg text-sm text-w-texto focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento';
const ETIQUETA = 'mb-1 block text-xs font-medium text-w-texto2';
const simbolo = (moneda: string | undefined): string => (moneda === 'USD' ? '$' : 'Bs');

/** Transferencia entre monedas distintas (D-10): tasa BCV/Binance sugerida y monto que llega, editable. La tasa no se guarda. */
function PanelTasaYDestino({ f }: { f: FormularioMovimiento }) {
  if (!f.monedasDistintas) return null;
  const { destino, bancaDestino } = f;
  return (
    <section aria-label="Tasa y monto que llega" className="space-y-3 rounded-lg border border-w-borde bg-w-grupo p-3">
      <div>
        <span className={ETIQUETA}>Tasa a usar (sugerencia)</span>
        <div role="group" aria-label="Fuente de la tasa" className="flex w-fit overflow-hidden rounded-lg border border-w-borde text-xs">
          {FUENTES_TASA.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-pressed={destino.tasaFuente === key}
              onClick={() => destino.elegirFuente(key)}
              className={`px-3 py-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-w-acento ${destino.tasaFuente === key ? 'bg-w-acento text-w-sobre-acento' : 'bg-w-tarjeta text-w-texto2'}`}
            >
              {label}{destino.tasas[key] != null ? ` (${destino.tasas[key]!.toLocaleString('es-VE', { maximumFractionDigits: 2 })})` : ''}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label htmlFor="monto-destino" className={ETIQUETA}>
          Monto que llega a {bancaDestino?.nombre ?? 'la cuenta destino'} <span className="text-w-texto2">({bancaDestino?.moneda})</span>
        </label>
        <div className="relative">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-w-texto2">{simbolo(bancaDestino?.moneda)}</span>
          <input
            id="monto-destino"
            type="number"
            step="0.01"
            min="0.01"
            inputMode="decimal"
            value={destino.texto}
            onChange={e => destino.escribir(e.target.value)}
            className={`${ENTRADA} pl-9`}
            placeholder="0.00"
          />
        </div>
        {bancaDestino?.moneda === 'VES' && <EquivalenteUsd montoBs={destino.numero} estado={f.tasasUsd} />}
        <p className="mt-1 text-xs text-w-texto2">Editable: ajústalo si negociaste una tasa distinta a la sugerida.</p>
        {destino.recalculado && (
          <p role="status" className="mt-1 text-xs text-amber-800">El monto de origen cambió: el monto que llega se recalculó con la tasa. Revísalo.</p>
        )}
        {destino.avisoTasa && <p role="status" className="mt-1 text-xs text-amber-800">{destino.avisoTasa}</p>}
      </div>
    </section>
  );
}

/** Pago a proveedor (egreso) o cobro de cliente (ingreso), opcional. El servidor lo registra como ADELANTO (AD-) o ANTICIPO (AC-). */
function CampoAtribucion({ f }: { f: FormularioMovimiento }) {
  const [abierto, setAbierto] = useState(false);
  if (f.tipo === 'transferencia') return null;
  const esEgreso = f.tipo === 'egreso';
  const { atribucion } = f;
  const lista = esEgreso ? atribucion.proveedores : atribucion.clientes;
  return (
    <div>
      <span className={ETIQUETA}>{esEgreso ? 'Adelanto a proveedor' : 'Anticipo de cliente'} <span className="text-w-texto2">(opcional)</span></span>
      <button type="button" onClick={() => setAbierto(true)} aria-haspopup="dialog" className={`${ENTRADA} flex items-center justify-between gap-2 text-left`}>
        <span className={atribucion.entidadId ? 'min-w-0 break-words' : 'text-w-texto2'}>
          {lista.find(e => e.id === atribucion.entidadId)?.nombre ?? '— Sin atribuir —'}
        </span>
        <ChevronDown size={14} aria-hidden="true" className="shrink-0 text-w-texto2" />
      </button>
      <p className="mt-1 text-xs text-w-texto2">
        {esEgreso
          ? 'Si lo atribuyes, se registra como un adelanto (AD-) al proveedor y aparece en su estado de cuenta.'
          : 'Si lo atribuyes, se registra como un anticipo (AC-) del cliente y aparece en su estado de cuenta.'}
      </p>
      {abierto && (
        <SeleccionarEntidadModal
          titulo={esEgreso ? 'Elegir proveedor' : 'Elegir cliente'}
          entidades={lista}
          onClose={() => setAbierto(false)}
          onSeleccionar={id => { atribucion.setEntidadId(id); setAbierto(false); }}
        />
      )}
    </div>
  );
}

function DescripcionYComprobantes({ f }: { f: FormularioMovimiento }) {
  return (
    <>
      <div>
        <label htmlFor="nota-movimiento" className={ETIQUETA}>Descripción <span className="text-w-texto2">(opcional)</span></label>
        <TextareaAutoCrecimiento
          id="nota-movimiento"
          unaLinea
          maxLength={200}
          value={f.descripcion}
          onChange={e => f.setDescripcion(e.target.value)}
          className={ENTRADA}
          placeholder="Descripción"
        />
      </div>
      <FotoMultiplePicker fotos={f.imagenes.comprobantes} onAgregar={f.imagenes.agregar} onQuitar={f.imagenes.quitar} label="Imágenes del comprobante (opcional)" />
    </>
  );
}

function CamposDeTexto({ f }: { f: FormularioMovimiento }) {
  const aviso = avisoFechaFutura(f.fecha, hoyNegocio());
  return (
    <>
      <div>
        <label htmlFor="fecha-movimiento" className={ETIQUETA}>Fecha</label>
        <input id="fecha-movimiento" type="date" value={f.fecha} onChange={e => f.setFecha(e.target.value)} className={ENTRADA} />
        {aviso && <p role="status" className="mt-1 text-xs text-amber-800">{aviso}</p>}
      </div>
      <div>
        <label htmlFor="referencia-movimiento" className={ETIQUETA}>Referencia <span className="text-w-texto2">(opcional)</span></label>
        <input id="referencia-movimiento" type="text" maxLength={50} value={f.referencia} onChange={e => f.setReferencia(e.target.value)} className={ENTRADA} placeholder="Ej: OC-2026-001, TRF-432" />
      </div>
    </>
  );
}

/** Vista 2 del modal "+": detalles (nota, fecha) y los campos propios del sistema (tasa, mesa de cambio, referencia, atribución, comprobantes). */
function VistaDetalles({ f }: { f: FormularioMovimiento }) {
  return (
    <div className="space-y-4 p-4">
      <DescripcionYComprobantes f={f} />
      <PanelTasaYDestino f={f} />
      {f.tipo === 'transferencia' && f.mesa.disponible && (
        <MesaCambioCampos
          mesa={f.mesa}
          bancaOrigen={f.bancaActual}
          bancaDestino={f.bancaDestino}
          monto={f.montoNum}
          montoDestino={f.monedasDistintas ? f.destino.numero : null}
        />
      )}
      <CamposDeTexto f={f} />
      <CampoAtribucion f={f} />
      <CampoPersona f={f} />
    </div>
  );
}

export default VistaDetalles;
