import type { Banca } from '@shared/types/index.js';
import BotonOjoSeleccion from './BotonOjoSeleccion';
import IconoTipoCuenta from './IconoTipoCuenta';
import { colorSegunSeleccion } from './inicio-estado-cuenta';
import { colorCuenta } from './wallet-cuentas-logica';
import { MONTO_OCULTO, formatearMonto, grupoDeBanca } from './wallet-grupos';
import type { EstadoCuentaSeleccion } from './wallet-prefs';
import { usePulsacionLarga } from './usePulsacionLarga';
import { avisoDeUmbral } from './wallet-tipos-cuenta';

interface Props {
  banca: Banca;
  /** Cómo está frente a la selección global: sin selección, elegida (en color) o fuera de ella (en gris). */
  estado: EstadoCuentaSeleccion;
  /** Hay selección múltiple en curso: tocar suma o quita en vez de mover la selección. */
  modoMultiple: boolean;
  /** Enmascarar el monto (preferencia global "Ocultar cantidades", la única que oculta montos). */
  ocultarTodo: boolean;
  onTocar: () => void;
  onMantener: () => void;
}

const BASE = 'flex h-full w-full touch-manipulation select-none flex-col gap-1.5 rounded-xl border bg-surface p-2.5 text-left shadow-sm transition-colors hover:bg-surface-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 sm:p-3';
const ESTILO_POR_ESTADO: Readonly<Record<EstadoCuentaSeleccion, string>> = {
  'sin-seleccion': 'border-border',
  seleccionada: 'border-brand-500 ring-2 ring-brand-500',
  gris: 'border-border',
};

/**
 * Mosaico de una cuenta en el Inicio (3 por fila): ícono de su tipo en su color, nombre en una línea y saldo en su moneda.
 * Tocar el mosaico o su ojo la deja como única cuenta elegida; mantener pulsado suma otras. Las no elegidas se ven en gris.
 */
function TileCuenta({ banca, estado, modoMultiple, ocultarTodo, onTocar, onMantener }: Props) {
  const manejadores = usePulsacionLarga({ alTocar: onTocar, alMantener: onMantener });
  const claveGrupo = grupoDeBanca(banca);
  const color = colorSegunSeleccion(colorCuenta(banca, claveGrupo), estado);
  const negativo = banca.saldo < 0 && !ocultarTodo;
  const aviso = ocultarTodo ? null : avisoDeUmbral(banca);
  const monto = ocultarTodo ? MONTO_OCULTO : formatearMonto(banca.saldo, banca.moneda);
  return (
    <div className="relative h-full">
      <button
        type="button"
        {...manejadores}
        aria-pressed={estado === 'seleccionada'}
        title={`${banca.nombre}. Toca para elegir solo esta cuenta; mantén pulsado para sumar más.`}
        className={`${BASE} ${ESTILO_POR_ESTADO[estado]} ${estado === 'gris' ? 'opacity-80' : ''}`}
      >
        <IconoTipoCuenta tipoWallet={banca.tipoWallet} grupo={claveGrupo} imagenUrl={estado === 'gris' ? null : banca.imagenUrl} tamano={32} colorPropio={color} />
        <span className="block truncate text-xs font-medium leading-snug text-text-primary sm:text-sm">{banca.nombre}</span>
        <span className={`block break-words text-[0.8125rem] font-bold leading-tight tabular-nums sm:text-base ${negativo ? 'text-w-negativo' : 'text-text-primary'}`}>
          {monto}
          {negativo && <span className="sr-only"> (saldo negativo)</span>}
        </span>
        {aviso && <span className={`block truncate text-[0.6875rem] font-medium ${aviso.tipo === 'bajo' ? 'text-w-negativo' : 'text-w-texto2'}`}>{aviso.texto}</span>}
      </button>
      <BotonOjoSeleccion
        nombre={banca.nombre}
        estado={estado}
        modoMultiple={modoMultiple}
        onTocar={onTocar}
        onMantener={onMantener}
        className="absolute right-1 top-1"
      />
    </div>
  );
}

export default TileCuenta;
