import { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeftRight, Pencil, Plus, X } from 'lucide-react';
import { useSoloEnLinea } from '../../../lib/offline/solo-en-linea';
import type { TipoInicial } from './movimiento-logica';

/** Pestañas que ofrece el botón: "Nuevo registro" abre en Gasto y "Transferencia" en Transferencia (como la app). */
export type TipoDesdeBoton = Extract<TipoInicial, 'GASTO' | 'TRANSFERENCIA'>;

interface Props {
  /** Qué eligió la persona. Quien monta el botón abre `CrearMovimientoModal` con `tipoInicial={tipo}`. */
  onElegir: (tipo: TipoDesdeBoton) => void;
  /** Posición. Por defecto abajo a la derecha POR ENCIMA de la mascota Nous (que vive por defecto en esa esquina), respetando el área segura del celular. */
  className?: string;
}

// Nous mide 48 px en el celular y hasta 116 px en pantallas anchas (tamaño "grande"), más 16 px de margen: el botón se
// sube lo justo para no taparla ni tapar su burbuja (5rem y 8.5rem).
const POSICION_POR_DEFECTO = 'right-[max(1rem,env(safe-area-inset-right))] bottom-[calc(5rem+env(safe-area-inset-bottom))] sm:bottom-[calc(8.5rem+env(safe-area-inset-bottom))]';

/**
 * Espacio que la página debe reservar al final de su contenido para que el botón flotante no tape la última fila
 * (alto del botón + su posición sobre Nous + área segura). Ponlo como último hijo de la columna que se desplaza: `<EspacioParaBotonFlotante />`.
 */
export const CLASE_ESPACIO_BOTON_FLOTANTE = 'h-36 pb-[env(safe-area-inset-bottom)] sm:h-52';
export function EspacioParaBotonFlotante() {
  return <div aria-hidden="true" className={CLASE_ESPACIO_BOTON_FLOTANTE} />;
}

const OPCIONES: ReadonlyArray<{ tipo: TipoDesdeBoton; etiqueta: string; icono: typeof Pencil }> = [
  { tipo: 'TRANSFERENCIA', etiqueta: 'Transferencia', icono: ArrowLeftRight },
  { tipo: 'GASTO', etiqueta: 'Nuevo registro', icono: Pencil },
];

/**
 * Botón "+" flotante con dos opciones, "Transferencia" y "Nuevo registro" (INI-16, REG-59). Escribe datos: sin conexión
 * se deshabilita con el motivo. Teclado: Enter/Espacio abre, ↑↓ mueve, Esc cierra y devuelve el foco al botón, Tab lo cierra.
 */
function BotonFlotanteNuevo({ onElegir, className = POSICION_POR_DEFECTO }: Props) {
  const enLinea = useSoloEnLinea();
  const [abierto, setAbierto] = useState(false);
  const contenedor = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const idMenu = useId();
  const sinConexion = enLinea.deshabilitado;

  // Al abrir, el foco pasa a la primera opción; al tocar fuera o al salir con Tab, se cierra.
  useEffect(() => {
    if (!abierto) return undefined;
    contenedor.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const fuera = (e: MouseEvent | TouchEvent) => {
      if (contenedor.current && !contenedor.current.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener('mousedown', fuera);
    document.addEventListener('touchstart', fuera);
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('touchstart', fuera); };
  }, [abierto]);

  const cerrarYEnfocar = () => { setAbierto(false); boton.current?.focus(); };
  const alTeclear = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && abierto) { e.preventDefault(); e.stopPropagation(); cerrarYEnfocar(); return; }
    // Tab saca el foco del menú (en táctil el foco no sirve para saber si se salió: ahí cierra el toque fuera).
    if (e.key === 'Tab' && abierto) { setAbierto(false); return; }
    if (!abierto || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    const items = Array.from(contenedor.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const actual = items.indexOf(document.activeElement as HTMLElement);
    const paso = e.key === 'ArrowDown' ? 1 : -1;
    items[(actual + paso + items.length) % items.length]?.focus();
  };
  const elegir = (tipo: TipoDesdeBoton) => { setAbierto(false); onElegir(tipo); };

  return (
    <div ref={contenedor} onKeyDown={alTeclear} className={`fixed z-30 flex flex-col items-end gap-2 print:hidden ${className}`}>
      {abierto && (
        <ul id={idMenu} role="menu" aria-label="Crear" className="flex flex-col items-end gap-2">
          {OPCIONES.map(({ tipo, etiqueta, icono: Icono }) => (
            <li key={tipo} role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => elegir(tipo)}
                className="flex items-center gap-2 rounded-full bg-w-tarjeta px-4 py-2.5 text-sm font-medium text-w-texto shadow-lg ring-1 ring-w-borde focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento"
              >
                <Icono size={18} aria-hidden="true" />
                {etiqueta}
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        ref={boton}
        type="button"
        onClick={() => setAbierto(a => !a)}
        disabled={sinConexion}
        title={sinConexion ? enLinea.titulo : undefined}
        aria-label={abierto ? 'Cerrar el menú de crear' : 'Crear un registro o una transferencia'}
        aria-haspopup="menu"
        aria-expanded={abierto}
        aria-controls={abierto ? idMenu : undefined}
        className="flex h-14 w-14 items-center justify-center rounded-full bg-w-acento text-w-sobre-acento shadow-lg focus:outline-none focus-visible:ring-4 focus-visible:ring-w-acento/40 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {abierto ? <X size={26} aria-hidden="true" /> : <Plus size={26} aria-hidden="true" />}
      </button>
    </div>
  );
}

export default BotonFlotanteNuevo;
