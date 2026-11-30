import type { CategoriaWallet, Movimiento } from '@shared/types/index.js';
import FilaRegistro, { type EstadoNavegacionRegistros } from './FilaRegistro';
import { TotalUsd } from './FranjaPeriodo';
import type { ClaveAccion, ContextoAcciones } from './registros-acciones';
import type { FilaVirtual, FlujoUsd } from './registros-patas';
import type { CabeceraSaldo } from './registros-saldo-grupo';
import { InfoTooltip } from '../../../components/ui';
import { ausenciaConocida, type MapaAsignaciones } from '../etiquetas/etiquetas-logica';

/** Un grupo de la lista (día, semana o mes) con sus filas y su ∑. El archivo conserva el nombre histórico: Inicio importa de aquí. */
export interface GrupoConFilas {
  clave: string;
  /** "HOY", "AYER", "16 NOV", "SEMANA 47" o "NOV 2026". */
  etiqueta: string;
  /** Texto secundario del encabezado (rango de la semana). */
  detalle: string | null;
  filas: FilaVirtual[];
  flujo: FlujoUsd;
}

/** Datos y acciones que comparten todas las filas de la lista. */
export interface ComunFilas {
  indiceCategorias: ReadonlyMap<string, CategoriaWallet>;
  nombreContraparte: (m: Movimiento) => string | null;
  nombresCuentas: ReadonlyMap<string, string>;
  hoy: string;
  ocultarCantidades: boolean;
  /** Enmascara los ∑ (ocultar cantidades). */
  ocultarSuma: boolean;
  estadoNavegacion: EstadoNavegacionRegistros;
  contextoAcciones: ContextoAcciones;
  onAccion: (clave: ClaveAccion, movimiento: Movimiento) => void;
  onDenegada: (motivo: string) => void;
  /** Selección múltiple de Registros (T9). Sin esto las filas son como siempre (Inicio no la usa). */
  seleccion?: { activa: boolean; marcados: ReadonlySet<string>; alternar: (id: string) => void };
  /** Personas de cada movimiento (etiquetas). `conocido`: ya se leyó todo el rango. Sin esto las filas no llevan chips de persona. */
  personas?: { mapa: MapaAsignaciones; conocido: boolean };
}

/** Filas de registros ya expandidas (también la usa el Inicio para sus registros recientes). */
export function ListaFilasRegistro({ filas, comun }: { filas: readonly FilaVirtual[]; comun: ComunFilas }) {
  return (
    <ul className="divide-y divide-w-borde">
      {filas.map(f => (
        <FilaRegistro
          key={f.clave}
          fila={f}
          categoria={f.movimiento.categoriaId ? comun.indiceCategorias.get(f.movimiento.categoriaId) : undefined}
          contraparte={comun.nombreContraparte(f.movimiento)}
          nombresCuentas={comun.nombresCuentas}
          hoy={comun.hoy}
          ocultarCantidades={comun.ocultarCantidades}
          estadoNavegacion={comun.estadoNavegacion}
          contextoAcciones={comun.contextoAcciones}
          onAccion={comun.onAccion}
          onDenegada={comun.onDenegada}
          onAlternar={comun.seleccion?.alternar}
          modoSeleccion={comun.seleccion?.activa}
          marcada={comun.seleccion?.marcados.has(f.movimiento.id)}
          personas={comun.personas?.mapa.get(f.movimiento.id)}
          personasConocidas={comun.personas ? ausenciaConocida(f.movimiento.tipo, comun.personas.conocido) : false}
        />
      ))}
    </ul>
  );
}

/** "Saldo $…" de la cabecera (REG-11 / REG-61). Con "—" la razón va en un tooltip; sin serie no se dibuja nada. */
function SaldoCabecera({ saldo }: { saldo: CabeceraSaldo }) {
  if (saldo.estado === 'ausente') return null;
  return (
    <span className="mt-0.5 flex items-center gap-1 text-xs font-normal" title={saldo.estado === 'valor' ? saldo.tooltip : undefined}>
      <span>Saldo <span className="tabular-nums">{saldo.texto}</span></span>
      {saldo.estado === 'sin-dato' && <InfoTooltip etiqueta="Por qué no hay saldo">{saldo.tooltip}</InfoTooltip>}
    </span>
  );
}

/** Un grupo (día, semana o mes): encabezado con su "Saldo" al cierre y su ∑, y sus filas. */
function SemanaRegistros({ grupo, comun, saldo }: { grupo: GrupoConFilas; comun: ComunFilas; saldo?: CabeceraSaldo }) {
  const id = `grupo-${grupo.clave}`;
  return (
    <section aria-labelledby={id} className="mb-5 rounded-2xl border border-w-borde bg-w-tarjeta">
      <header className="flex items-baseline justify-between gap-3 rounded-t-2xl bg-w-grupo px-4 py-2 text-sm text-w-texto2">
        <div>
          <h3 id={id} className="font-semibold">
            {grupo.etiqueta}{grupo.detalle && <span className="font-normal"> · {grupo.detalle}</span>}
          </h3>
          {saldo && <SaldoCabecera saldo={saldo} />}
        </div>
        <span className="text-right">
          <TotalUsd flujo={grupo.flujo} oculto={comun.ocultarSuma} />
          {grupo.flujo.sinEquivalente > 0 && <span className="block text-xs">{grupo.flujo.sinEquivalente} sin equivalente USD</span>}
        </span>
      </header>
      <ListaFilasRegistro filas={grupo.filas} comun={comun} />
    </section>
  );
}

export default SemanaRegistros;
