import ImagenDeOperacion from '../../components/ImagenDeOperacion';
import { useState } from 'react';
import VisorFotos from '../../components/VisorFotos';

interface Props {
  /** URLs de los comprobantes de la fila; sin ninguna no se dibuja nada. */
  comprobantes?: readonly string[];
}

/** Miniaturas clicables de los comprobantes de un pago/cobro en el estado de cuenta; al tocar una se abre ampliada. */
function MiniaturasComprobantes({ comprobantes }: Props) {
  const [abierta, setAbierta] = useState<number | null>(null);
  const fotos = comprobantes ? [...comprobantes] : [];
  if (fotos.length === 0) return null;

  return (
    <div className="mt-1 flex flex-wrap gap-1.5 print:hidden">
      {fotos.map((url, i) => (
        <button
          key={`${i}-${url}`}
          type="button"
          onClick={() => setAbierta(i)}
          aria-label={fotos.length === 1 ? 'Ver comprobante' : `Ver comprobante ${i + 1} de ${fotos.length}`}
          title="Ver comprobante"
          className="h-10 w-10 shrink-0 overflow-hidden rounded-md border border-border focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
        >
          <ImagenDeOperacion loading="lazy" decoding="async" src={url} alt="" className="h-full w-full object-cover" />
        </button>
      ))}
      {abierta !== null && (
        <VisorFotos fotos={fotos} indice={abierta} onCambiar={setAbierta} onCerrar={() => setAbierta(null)} alt="Comprobante ampliado" />
      )}
    </div>
  );
}

export default MiniaturasComprobantes;
