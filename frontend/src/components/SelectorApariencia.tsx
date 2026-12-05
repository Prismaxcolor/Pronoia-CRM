import { Monitor, Moon, Sun } from 'lucide-react';
import { useTemaApariencia } from '../hooks/use-tema-apariencia';
import { OPCIONES_APARIENCIA, type PreferenciaTema } from '../lib/tema-apariencia';

const ICONOS: Record<PreferenciaTema, typeof Sun> = { claro: Sun, oscuro: Moon, auto: Monitor };
const ORDEN: readonly PreferenciaTema[] = ['claro', 'oscuro', 'auto'];

/** Selector de apariencia con las tres opciones visibles (Perfil). */
export function SelectorApariencia() {
  const [preferencia, cambiar] = useTemaApariencia();
  return (
    <div role="radiogroup" aria-label="Apariencia de la aplicación" className="flex flex-wrap gap-2">
      {OPCIONES_APARIENCIA.map(({ valor, etiqueta }) => {
        const Icono = ICONOS[valor];
        const activo = preferencia === valor;
        return (
          <button
            key={valor}
            type="button"
            role="radio"
            aria-checked={activo}
            onClick={() => cambiar(valor)}
            className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
              activo ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-border bg-surface text-text-primary hover:bg-surface-hover'
            }`}
          >
            <Icono size={16} aria-hidden="true" />
            {etiqueta}
          </button>
        );
      })}
    </div>
  );
}

/** Botón compacto del menú lateral: alterna Claro, Oscuro y Automático. */
export function BotonApariencia({ className = '' }: { className?: string }) {
  const [preferencia, cambiar] = useTemaApariencia();
  const siguiente = ORDEN[(ORDEN.indexOf(preferencia) + 1) % ORDEN.length];
  const Icono = ICONOS[preferencia];
  const nombre = OPCIONES_APARIENCIA.find(o => o.valor === preferencia)?.etiqueta ?? 'Claro';
  const nombreSiguiente = OPCIONES_APARIENCIA.find(o => o.valor === siguiente)?.etiqueta ?? 'Claro';
  return (
    <button
      type="button"
      onClick={() => cambiar(siguiente)}
      aria-label={`Apariencia: ${nombre}. Cambiar a ${nombreSiguiente}`}
      title={`Apariencia: ${nombre}`}
      className={className}
    >
      <Icono size={18} aria-hidden="true" />
    </button>
  );
}
