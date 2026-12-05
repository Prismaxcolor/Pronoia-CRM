import { Sparkles } from 'lucide-react';
import { colorTextoSobre } from '../../cochinito/categorias/categorias-logica';
import { TEXTO_SIN_IDENTIFICAR, type ChipPersona as DatosChip } from './etiquetas-logica';

const BASE = 'inline-flex max-w-[min(14rem,calc(100vw-10rem))] items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium';

/**
 * Chip de la persona de un movimiento. Siempre lleva TEXTO (el color nunca va solo). Con color propio usa ese color de fondo y
 * el texto con contraste; sin color, tokens neutros del sistema (también en modo oscuro). La segunda persona va más tenue y
 * una asignación del sistema lleva el ícono "Auto".
 */
export function ChipPersona({ chip }: { chip: DatosChip }) {
  const estilo = chip.color ? { backgroundColor: chip.color, color: colorTextoSobre(chip.color) } : undefined;
  const clases = chip.color ? '' : 'border border-w-borde bg-w-grupo text-w-texto';
  const borde = chip.origen === 'importada' ? 'border border-dashed border-w-texto2' : '';
  return (
    <span title={chip.descripcion} style={estilo} className={`${BASE} ${clases} ${borde} ${chip.secundaria ? 'opacity-75' : ''}`}>
      {chip.origen === 'automatica' && <Sparkles size={11} aria-hidden="true" className="shrink-0" />}
      <span className="truncate">{chip.texto}</span>
      <span className="sr-only">{`. ${chip.descripcion}`}</span>
    </span>
  );
}

/** "Sin identificar": chip gris con texto, no interactivo (la fila entera ya es un enlace). */
export function ChipSinIdentificar() {
  return (
    <span title="Este movimiento aún no tiene persona. Puedes asignarla en «Sin identificar»." className={`${BASE} border border-dashed border-w-borde bg-w-grupo text-w-texto2`}>
      {TEXTO_SIN_IDENTIFICAR}
    </span>
  );
}
