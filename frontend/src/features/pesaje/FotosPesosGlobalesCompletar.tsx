import ImagenDeOperacion from '../../components/ImagenDeOperacion';
import { useState } from 'react';
import { Camera } from 'lucide-react';
import VisorFotos from '../../components/VisorFotos';
import type { FotoPesoGlobal } from './completar-ticket-logica';

interface Props {
  fotos: ReadonlyArray<FotoPesoGlobal>;
}

/** Miniaturas de las fotos de todos los pesos globales (del ticket y de los unidos) al completar. */
function FotosPesosGlobalesCompletar({ fotos }: Props) {
  const [abierta, setAbierta] = useState<number | null>(null);
  if (fotos.length === 0) return null;

  return (
    <div className="border border-border rounded-lg p-3 space-y-2 bg-surface-alt/40">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary">
        <Camera size={13} aria-hidden="true" /> Fotos de los pesos globales ({fotos.length})
      </p>
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
        {fotos.map((f, i) => (
          <li key={f.clave}>
            <button
              type="button"
              onClick={() => setAbierta(i)}
              aria-label={`Ver en grande la foto: ${f.label}`}
              className="relative block aspect-square w-full overflow-hidden rounded-lg border border-border focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            >
              <ImagenDeOperacion src={f.url} alt={f.label} loading="lazy" decoding="async" className="h-full w-full object-cover" />
              <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-1.5 py-1 text-left text-[10px] leading-tight text-white">{f.label}</span>
            </button>
          </li>
        ))}
      </ul>
      {abierta !== null && (
        <VisorFotos
          fotos={fotos.map(f => f.url)}
          indice={abierta}
          onCambiar={setAbierta}
          onCerrar={() => setAbierta(null)}
          pie={fotos[abierta]?.label}
          alt="Foto del pesaje global ampliada"
        />
      )}
    </div>
  );
}

export default FotosPesosGlobalesCompletar;
