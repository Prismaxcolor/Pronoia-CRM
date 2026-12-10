import ImagenDeOperacion from '../../../components/ImagenDeOperacion';
import { memo, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeftRight, Check } from 'lucide-react';
import type { CategoriaWallet, Movimiento } from '@shared/types/index.js';
import { Insignia } from '../../../components/ui';
import { rutaDetalleMovimiento } from '../../cochinito/detalle-movimiento';
import { colorTextoSobre } from '../../cochinito/categorias/categorias-logica';
import { formatearMonto } from '../wallet-grupos';
import MenuAccionesFila from './MenuAccionesFila';
import { accionesPosibles, type ClaveAccion, type ContextoAcciones } from './registros-acciones';
import { CUENTA_NO_DISPONIBLE, esCompleto, textoFecha } from './registros-logica';
import { usdParaMostrar, type FilaVirtual } from './registros-patas';
import { enmascararSiOculto, textoLibreSegunPrivacidad } from './registros-privacidad';
import { estadoVisible, sentidoDeMonto, sentidoDePata, terceroDeFila, textoFaltaCobrar, textoMontoFila, tituloDeFila, tonoDeFila } from './registros-texto';
import type { TonoMonto } from './registros-logica';
import { usePulsacionLarga } from './usePulsacionLarga';
import { ChipPersona, ChipSinIdentificar } from '../etiquetas/ChipPersona';
import { chipsDeMovimiento, type ParAsignaciones } from '../etiquetas/etiquetas-logica';

const COLOR_TRANSFERENCIA = '#A3E635';
const TEXTO_SOBRE_TRANSFERENCIA = '#1F2937';

const CLASE_TONO: Record<TonoMonto, string> = {
  negativo: 'text-w-negativo',
  positivo: 'text-w-positivo',
  neutro: 'text-w-texto',
};

/** Lo que lleva el enlace al detalle: la lista de la que se viene y a dónde volver (Registros con sus filtros). */
export interface EstadoNavegacionRegistros {
  navegacion: string[];
  origen: string;
}

interface Props {
  fila: FilaVirtual;
  categoria: CategoriaWallet | undefined;
  /** Nombre de proveedor/cliente (o null si no hay o no se pudo leer). */
  contraparte: string | null;
  nombresCuentas: ReadonlyMap<string, string>;
  hoy: string;
  ocultarCantidades: boolean;
  estadoNavegacion: EstadoNavegacionRegistros;
  contextoAcciones: ContextoAcciones;
  onAccion: (clave: ClaveAccion, movimiento: Movimiento) => void;
  onDenegada: (motivo: string) => void;
  /** Selección múltiple (T9). Sin `onAlternar` la fila se comporta como siempre (p. ej. en el Inicio). */
  onAlternar?: (id: string) => void;
  modoSeleccion?: boolean;
  marcada?: boolean;
  /** Persona(s) del movimiento (etiquetas) y si ya se cargaron: sin cargarlas no se afirma "Sin identificar". Opcional (el Inicio no las usa). */
  personas?: ParAsignaciones;
  personasConocidas?: boolean;
}

/** Círculo con el color de la categoría. Decorativo: el nombre va siempre en texto. */
function IconoRegistro({ m, categoria }: { m: Movimiento; categoria: CategoriaWallet | undefined }) {
  let fondo = 'var(--color-w-borde)';
  let texto = 'var(--color-w-texto2)';
  let contenido: React.ReactNode = '?';
  if (m.tipo === 'transferencia') {
    fondo = COLOR_TRANSFERENCIA;
    texto = TEXTO_SOBRE_TRANSFERENCIA;
    contenido = <ArrowLeftRight size={22} strokeWidth={2.25} />;
  } else if (m.comisionDeId != null || m.mesaComisionDeId != null) {
    contenido = '%';
  } else if (categoria) {
    fondo = categoria.color;
    texto = colorTextoSobre(categoria.color);
    contenido = categoria.imagenUrl
      ? <ImagenDeOperacion src={categoria.imagenUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
      : categoria.nombre.charAt(0).toUpperCase();
  }
  return (
    <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full text-lg font-semibold" style={{ backgroundColor: fondo, color: texto }}>
      {contenido}
    </span>
  );
}

/** "Origen → Destino" con la cuenta de ESTA fila en negrita. */
function LineaCuentas({ fila, nombres }: { fila: FilaVirtual; nombres: ReadonlyMap<string, string> }) {
  const m = fila.movimiento;
  const nombre = (id: string): string => nombres.get(id) ?? CUENTA_NO_DISPONIBLE;
  const negrita = 'font-semibold text-w-texto';
  if (fila.pata === 'unica' || !m.bancaDestinoId) {
    return <p className="break-words text-sm text-w-texto2"><b className="font-semibold text-w-texto">{nombre(m.bancaOrigenId)}</b></p>;
  }
  const esOrigen = fila.pata === 'origen';
  return (
    <p className="break-words text-sm text-w-texto2">
      <span className={esOrigen ? negrita : undefined}>{nombre(m.bancaOrigenId)}</span>
      <span aria-label=" a "> → </span>
      <span className={esOrigen ? undefined : negrita}>{nombre(m.bancaDestinoId)}</span>
    </p>
  );
}

function Etiquetas({ m, contraparte, personas, conocidas }: { m: Movimiento; contraparte: string | null; personas?: ParAsignaciones; conocidas: boolean }) {
  const estado = estadoVisible(m);
  const tercero = terceroDeFila(m, contraparte);
  const { chips, sinIdentificar } = useMemo(() => chipsDeMovimiento(personas, { conocido: conocidas, anulado: m.anulado }), [personas, conocidas, m.anulado]);
  if (!estado && !tercero && chips.length === 0 && !sinIdentificar) return null;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1.5">
      {estado && <Insignia tono={estado.tono}>{estado.texto}</Insignia>}
      {tercero && <Insignia tono={tercero.tono}><span className="max-w-[min(16rem,calc(100vw-10rem))] truncate">{tercero.texto}</span></Insignia>}
      {chips.map(c => <ChipPersona key={c.clave} chip={c} />)}
      {sinIdentificar && <ChipSinIdentificar />}
    </span>
  );
}

function ColumnaMonto({ fila, hoy, ocultarCantidades }: Pick<Props, 'fila' | 'hoy' | 'ocultarCantidades'>) {
  const m = fila.movimiento;
  const tachado = m.anulado ? 'line-through' : '';
  const ocultar = (texto: string) => enmascararSiOculto(texto, ocultarCantidades);
  const usd = usdParaMostrar(fila);
  const falta = textoFaltaCobrar(fila);
  const pendiente = fila.estadoCobro === 'pendiente';
  const texto = textoMontoFila(fila);
  const sentidoMonto = sentidoDeMonto(fila);
  return (
    <span className="block text-right">
      <span className={`block whitespace-nowrap text-base font-bold tabular-nums ${m.anulado ? 'text-w-texto2' : CLASE_TONO[tonoDeFila(fila)]} ${tachado}`}>
        {sentidoMonto && <span className="sr-only">{sentidoMonto}: </span>}
        {pendiente ? texto : ocultar(texto)}
      </span>
      {usd != null && <span className={`block whitespace-nowrap text-xs tabular-nums text-w-texto2 ${tachado}`}>≈ {ocultar(formatearMonto(usd, 'USD'))}<span className="sr-only"> en dólares</span></span>}
      {falta && <span className="block text-xs text-w-texto2">{ocultar(falta)}</span>}
      <span className="block text-xs text-w-texto2">{textoFecha(m.fecha.slice(0, 10), hoy)}</span>
    </span>
  );
}

function FilaRegistro({ fila, categoria, contraparte, nombresCuentas, hoy, ocultarCantidades, estadoNavegacion, contextoAcciones, onAccion, onDenegada, onAlternar, modoSeleccion = false, marcada = false, personas, personasConocidas = false }: Props) {
  const navegar = useNavigate();
  const m = fila.movimiento;
  const titulo = tituloDeFila(fila, categoria?.nombre ?? null);
  const sentido = sentidoDePata(fila.pata);
  const { acciones, nota } = useMemo(() => accionesPosibles(m, contextoAcciones), [m, contextoAcciones]);
  const { manejadores, consumirClic } = usePulsacionLarga(() => onAlternar?.(m.id));
  // Con la selección activa un toque marca o desmarca (no abre el detalle); tras una pulsación larga se ignora el clic que sigue.
  const alClic = (e: React.MouseEvent) => {
    if (!onAlternar) return;
    if (consumirClic()) { e.preventDefault(); return; }
    if (modoSeleccion) { e.preventDefault(); onAlternar(m.id); }
  };
  const alElegir = (clave: ClaveAccion) => {
    if (clave === 'detalle') navegar(rutaDetalleMovimiento(m.id), { state: estadoNavegacion });
    else onAccion(clave, m);
  };

  return (
    <li className={`flex items-start hover:bg-w-grupo ${marcada ? 'bg-w-grupo' : ''}`} aria-selected={onAlternar ? marcada : undefined}>
      {/* Cuadrícula: icono | título | monto, y debajo (a todo el ancho en móvil) cuentas, descripción y etiquetas. Así la ruta
          de una transferencia y los nombres largos se leen completos en 390 px y nada empuja el ancho de la página. */}
      <Link
        to={rutaDetalleMovimiento(m.id)}
        state={estadoNavegacion}
        onClick={alClic}
        {...(onAlternar ? manejadores : {})}
        className="select-none [-webkit-touch-callout:none] grid min-w-0 flex-1 grid-cols-[2.75rem_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-0.5 py-3 pl-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-w-acento"
      >
        <span className="relative col-start-1 row-span-2 row-start-1 shrink-0">
          {marcada ? (
            <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-full bg-w-acento text-w-sobre-acento"><Check size={22} strokeWidth={3} /></span>
          ) : <IconoRegistro m={m} categoria={categoria} />}
          {esCompleto(m) && (
            <span title="Completo" className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-w-positivo text-w-fondo ring-2 ring-w-tarjeta">
              <Check size={10} strokeWidth={4} aria-hidden="true" />
              <span className="sr-only">Completo</span>
            </span>
          )}
        </span>
        <span className={`col-start-2 row-start-1 line-clamp-2 min-w-0 break-words text-base font-medium ${m.anulado ? 'line-through' : ''}`}>
          {titulo}{sentido && <span className="sr-only"> ({sentido})</span>}
        </span>
        <span className="col-start-3 row-start-1 sm:row-span-2">
          <ColumnaMonto fila={fila} hoy={hoy} ocultarCantidades={ocultarCantidades} />
        </span>
        <span className="col-start-2 col-end-4 row-start-2 min-w-0 sm:col-end-3">
          <LineaCuentas fila={fila} nombres={nombresCuentas} />
          {m.descripcion && <span className="line-clamp-3 break-words text-sm italic text-w-texto2">“{textoLibreSegunPrivacidad(m.descripcion, ocultarCantidades)}”</span>}
          <Etiquetas m={m} contraparte={contraparte} personas={personas} conocidas={personasConocidas} />
        </span>
      </Link>
      <div className="flex shrink-0 items-center py-2.5 pl-1 pr-2">
        {onAlternar && (
          <label className={`${modoSeleccion ? 'flex' : 'hidden md:flex'} h-11 w-8 cursor-pointer items-center justify-center`}>
            <input type="checkbox" checked={marcada} onChange={() => onAlternar(m.id)} aria-label={`Seleccionar ${sentido ? `${titulo} (${sentido})` : titulo}`} className="h-4 w-4 accent-[var(--color-w-acento)]" />
          </label>
        )}
        {!modoSeleccion && <MenuAccionesFila nombreFila={sentido ? `${titulo} (${sentido})` : titulo} acciones={acciones} nota={nota} onSeleccionar={alElegir} onDenegada={onDenegada} />}
      </div>
    </li>
  );
}

export default memo(FilaRegistro);
