import { formatearKgPesaje } from '../pesaje/pesaje-nuevo-logica';

interface Props {
  pesoEntrada: number;
  totalSalidas: number;
  /** Etiqueta de la última línea: "Merma", "Restante" o "Excedente". */
  etiquetaResto: string;
  /** Valor que se muestra en la última línea. */
  valorResto: number;
  /** Pinta la última línea en rojo (la merma o el restante quedó negativo). */
  restoNegativo: boolean;
  fotosEntrada?: string[];
}

/** Resumen de un formulario de completar: entrada, salidas y lo que queda. */
function ResumenSalidasCard({ pesoEntrada, totalSalidas, etiquetaResto, valorResto, restoNegativo, fotosEntrada = [] }: Props) {
  return (
    <div className="bg-surface-alt rounded-lg p-3 mb-4 text-xs space-y-1 border border-border">
      <div className="flex justify-between text-text-secondary"><span>Entrada total</span><span className="font-medium">{formatearKgPesaje(pesoEntrada)} kg</span></div>
      <div className="flex justify-between text-text-secondary"><span>Salidas totales</span><span className="font-medium">{formatearKgPesaje(totalSalidas)} kg</span></div>
      <div className={`flex justify-between font-medium ${restoNegativo ? 'text-red-600' : 'text-text-muted'}`}>
        <span>{etiquetaResto}</span><span>{formatearKgPesaje(valorResto)} kg</span>
      </div>
      {fotosEntrada.length > 0 && (
        <div className="pt-2 border-t border-border">
          <p className="mb-2 text-text-secondary">Fotos del peso de entrada</p>
          <div className="flex flex-wrap gap-2">
            {fotosEntrada.map((url, i) => (
              <a key={`${url}-${i}`} href={url} target="_blank" rel="noopener noreferrer" aria-label={`Abrir foto de entrada ${i + 1}`}>
                <img src={url} alt={`Peso de entrada ${i + 1}`} className="h-20 w-20 rounded object-cover border border-border" loading="lazy" />
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default ResumenSalidasCard;
