import { Eye } from 'lucide-react';
import { etiquetaOjoCuenta } from './inicio-estado-cuenta';
import type { EstadoCuentaSeleccion } from './wallet-prefs';
import { usePulsacionLarga } from './usePulsacionLarga';

interface Props {
  nombre: string;
  estado: EstadoCuentaSeleccion;
  modoMultiple: boolean;
  onTocar: () => void;
  onMantener: () => void;
  /** Tamaño del ícono en px. */
  tamano?: number;
  className?: string;
}

/** El "ojo" de una cuenta: selector global (toque = elegir solo esa; mantener pulsado = sumar otra). NO oculta montos. */
function BotonOjoSeleccion({ nombre, estado, modoMultiple, onTocar, onMantener, tamano = 14, className = '' }: Props) {
  const manejadores = usePulsacionLarga({ alTocar: onTocar, alMantener: onMantener });
  const seleccionada = estado === 'seleccionada';
  return (
    <button
      type="button"
      {...manejadores}
      aria-pressed={seleccionada}
      aria-label={etiquetaOjoCuenta(nombre, estado, modoMultiple)}
      title="Elegir esta cuenta (mantén pulsado para sumar más cuentas)"
      className={`touch-manipulation select-none rounded-full p-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${seleccionada ? 'bg-brand-600 text-white' : 'text-text-muted hover:bg-surface-hover hover:text-text-primary'} ${className}`}
    >
      <Eye size={tamano} aria-hidden="true" />
    </button>
  );
}

export default BotonOjoSeleccion;
