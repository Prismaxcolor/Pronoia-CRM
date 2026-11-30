import { useEffect, useRef, useState } from 'react';
import {
  FILAS_TECLADO, estadoDesdeValor, numeroDeEstado, operacionPendiente, operandoVisible, pulsarTecla,
  type EstadoCalculadora, type TeclaCalculadora,
} from './calculadora-logica';

interface Props {
  /** Texto del monto (o de la operación en curso). El modal lo guarda y lo devuelve; '' = vacío. */
  valor: string;
  /** Se llama con cada cambio: el texto nuevo y su valor numérico (null si está vacío o en "Error"). */
  onCambio: (valor: string, numero: number | null) => void;
  /** Código de moneda que se muestra a la derecha (USD, VEF…). */
  moneda: string;
  /** Color de acento (hex) para la tecla "=" y el borde; por defecto el acento del sistema. */
  colorAcento?: string;
  deshabilitado?: boolean;
}

const ETIQUETA_TECLA: Readonly<Record<string, string>> = { '⌫': 'Borrar', '=': 'Igual', '÷': 'Dividir', '×': 'Multiplicar', '−': 'Restar', '+': 'Sumar', '.': 'Punto decimal' };
const esOperadorTecla = (t: TeclaCalculadora): boolean => ['÷', '×', '−', '+'].includes(t);

/** Teclas físicas que equivalen a una tecla de la calculadora (null = no aplica). */
function teclaDeEvento(e: React.KeyboardEvent): string | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  if (/^\d$/.test(e.key) || ['+', '-', '*', '/', '.', ','].includes(e.key)) return e.key;
  if (e.key === 'Backspace') return '⌫';
  if (e.key === 'Enter' || e.key === '=') return '=';
  return null;
}

/**
 * Calculadora del monto (teclado propio de la app: 7 8 9 ÷ / 4 5 6 × / 1 2 3 − / . 0 ⌫ + / =).
 * Evalúa de izquierda a derecha. El botón de guardar lo pone el modal; Enter dentro de la calculadora solo
 * resuelve la operación ("=") y no envía el formulario.
 */
function CalculadoraMonto({ valor, onCambio, moneda, colorAcento, deshabilitado = false }: Props) {
  const [estado, setEstado] = useState<EstadoCalculadora>(() => estadoDesdeValor(valor));
  const ultimoEmitido = useRef(valor);

  // Si el modal cambia el valor desde fuera (reinicio, otra cuenta), se vuelve a leer.
  useEffect(() => {
    if (valor !== ultimoEmitido.current) {
      ultimoEmitido.current = valor;
      setEstado(estadoDesdeValor(valor));
    }
  }, [valor]);

  const pulsar = (tecla: string) => {
    if (deshabilitado) return;
    const siguiente = pulsarTecla(estado, tecla);
    if (siguiente === estado) return;
    setEstado(siguiente);
    ultimoEmitido.current = siguiente.expresion;
    onCambio(siguiente.expresion, numeroDeEstado(siguiente));
  };

  const acento = colorAcento ?? 'var(--color-w-acento)';
  const pendiente = operacionPendiente(estado);
  const grande = operandoVisible(estado);
  const largo = grande.length > 12;

  return (
    <div
      role="group"
      aria-label="Calculadora del monto"
      onKeyDown={e => {
        const t = teclaDeEvento(e);
        if (t === null) return;
        e.preventDefault();
        pulsar(t);
      }}
    >
      <div className="rounded-xl bg-w-grupo px-4 py-3" style={{ borderLeft: `4px solid ${acento}` }}>
        <p className="h-4 truncate text-right text-xs text-w-texto2" aria-hidden={pendiente === ''}>{pendiente}</p>
        <div className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 flex-1 truncate text-right text-w-texto">
            <output aria-live="polite" className={`font-semibold tabular-nums ${largo ? 'text-2xl' : 'text-4xl'} ${estado.error ? 'text-w-negativo' : ''}`}>
              {grande}
            </output>
          </span>
          <span className="shrink-0 text-sm font-medium text-w-texto2">{moneda}</span>
        </div>
      </div>
      <div className="mt-2 grid grid-cols-4 gap-2">
        {FILAS_TECLADO.flat().map(tecla => {
          const esIgual = tecla === '=';
          return (
            <button
              key={tecla}
              type="button"
              disabled={deshabilitado}
              aria-label={ETIQUETA_TECLA[tecla] ?? tecla}
              onClick={() => pulsar(tecla)}
              style={esIgual ? { backgroundColor: acento, color: 'var(--color-w-sobre-acento)' } : undefined}
              className={`${esIgual ? 'col-span-4' : ''} min-h-12 rounded-lg border border-w-borde text-lg font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento disabled:cursor-not-allowed disabled:opacity-50 ${
                esIgual ? 'border-transparent' : esOperadorTecla(tecla) ? 'bg-w-grupo text-w-acento' : 'bg-w-tarjeta text-w-texto'
              }`}
            >
              {tecla}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default CalculadoraMonto;
