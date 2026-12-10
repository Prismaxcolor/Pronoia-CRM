import type { KeyboardEvent } from 'react';
import { ArrowLeft, Check, X } from 'lucide-react';
import { colorTextoSobre } from '../categorias/categorias-logica';
import type { TipoMovimiento, VistaModal } from './movimiento-logica';

interface Props {
  tipo: TipoMovimiento;
  onTipo: (tipo: TipoMovimiento) => void;
  /** Color de la cuenta elegida (hex); null = cabecera neutra del sistema. Solo cambia el acento, no la paleta de marca. */
  colorHex: string | null;
  vista: VistaModal;
  /** Título de la barra: "Nuevo registro", el monto en la vista de detalles, "Categoría". */
  titulo: string;
  guardando: boolean;
  /** Resultado desconocido tras un fallo: no se puede cambiar el tipo (ni nada que viaje en el envío). */
  congelado?: boolean;
  onCerrar: () => void;
  onVolver: () => void;
}

/** Pestañas en el orden de la app: Ingreso, Gasto, Transferencia. */
const PESTANAS: ReadonlyArray<{ tipo: TipoMovimiento; etiqueta: string }> = [
  { tipo: 'ingreso', etiqueta: 'Ingreso' },
  { tipo: 'egreso', etiqueta: 'Gasto' },
  { tipo: 'transferencia', etiqueta: 'Transferencia' },
];

const BOTON_ICONO = 'flex h-10 w-10 shrink-0 items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-current';

function Pestanas({ tipo, onTipo, deshabilitado }: { tipo: TipoMovimiento; onTipo: (t: TipoMovimiento) => void; deshabilitado: boolean }) {
  const mover = (e: KeyboardEvent<HTMLDivElement>) => {
    const paso = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (paso === 0 || deshabilitado) return;
    e.preventDefault();
    const indice = PESTANAS.findIndex(p => p.tipo === tipo);
    const siguiente = PESTANAS[(indice + paso + PESTANAS.length) % PESTANAS.length]!;
    onTipo(siguiente.tipo);
    (e.currentTarget.querySelector(`[data-tipo="${siguiente.tipo}"]`) as HTMLElement | null)?.focus();
  };
  return (
    <div role="tablist" aria-label="Tipo de registro" onKeyDown={mover} className="flex">
      {PESTANAS.map(p => (
        <button
          key={p.tipo}
          type="button"
          role="tab"
          data-tipo={p.tipo}
          aria-selected={tipo === p.tipo}
          tabIndex={tipo === p.tipo ? 0 : -1}
          disabled={deshabilitado}
          onClick={() => onTipo(p.tipo)}
          className={`flex-1 border-b-4 py-2.5 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-current ${
            tipo === p.tipo ? 'border-current' : 'border-transparent opacity-70'
          }`}
        >
          {p.etiqueta}
        </button>
      ))}
    </div>
  );
}

/**
 * Barra del modal "+": ✕ (o ← en las vistas internas), título y "Guardar" SIEMPRE activo (valida al pulsar; solo se
 * deshabilita mientras guarda, para no duplicar). Toma el color de la cuenta elegida (FRM-31); las pestañas solo en la calculadora.
 */
function EncabezadoMovimiento({ tipo, onTipo, colorHex, vista, titulo, guardando, congelado = false, onCerrar, onVolver }: Props) {
  const estilo = colorHex ? { backgroundColor: colorHex, color: colorTextoSobre(colorHex) } : undefined;
  const clases = colorHex ? '' : 'bg-w-grupo text-w-texto';
  return (
    <header style={estilo} className={`${clases} shrink-0 pt-[env(safe-area-inset-top)]`}>
      <div className="flex items-center gap-1 px-2 py-1">
        {vista === 'calculadora' ? (
          <button type="button" onClick={onCerrar} disabled={guardando} aria-label="Cerrar" className={BOTON_ICONO}><X size={22} aria-hidden="true" /></button>
        ) : (
          <button type="button" onClick={onVolver} disabled={guardando} aria-label="Volver a la calculadora" className={BOTON_ICONO}><ArrowLeft size={22} aria-hidden="true" /></button>
        )}
        <h2 className="min-w-0 flex-1 truncate text-base font-semibold">{titulo}</h2>
        <button
          type="submit"
          disabled={guardando}
          className="flex h-10 shrink-0 items-center gap-1 rounded-full border border-current px-4 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-current disabled:opacity-60"
        >
          <Check size={18} aria-hidden="true" />
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
      {vista === 'calculadora' && <Pestanas tipo={tipo} onTipo={onTipo} deshabilitado={guardando || congelado} />}
    </header>
  );
}

export default EncabezadoMovimiento;
