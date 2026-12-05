import { redondearKg } from './peso-kg.js';
import {
  desgloseTaraCoincide,
  sumaTarasDetalle,
  tarasDetalleARpc,
  tarasDetalleDesdeBd,
  type TaraDetalleInput,
  type TaraDetallePublico,
} from './taras-detalle.js';

/** Salida al completar una transformación, con el desglose opcional de sus taras
 *  (saca + cesta...). `tara` es siempre la suma; sin desglose es una sola tara. */
export interface SalidaConTaras {
  productoId?: string | null;
  loteDestinoId?: string | null;
  pesoBruto: number;
  tara: number;
  tarasDetalle?: ReadonlyArray<TaraDetalleInput> | null;
}

/** Fila de transformacion_salida_detalle tal como la devuelve la BD. */
export interface FilaSalidaBd {
  id: string;
  producto_id: string | null;
  lote_destino_id: string | null;
  peso_bruto: number | string;
  tara: number | string;
  /** Opcional: orden estable de inserción para desempatar salidas idénticas. */
  created_at?: string | null;
}

const fmtKg = (n: number): string => n.toFixed(3).replace(/\.?0+$/, '');

/** Primer error de coherencia entre cada desglose y su tara total, o null si todo cuadra. */
export function errorTarasSalidas(salidas: ReadonlyArray<SalidaConTaras>): string | null {
  for (let i = 0; i < salidas.length; i++) {
    const { tarasDetalle, tara } = salidas[i];
    if (desgloseTaraCoincide(tarasDetalle, tara)) continue;
    return (
      `Salida ${i + 1}: las taras (${fmtKg(sumaTarasDetalle(tarasDetalle ?? []))} kg) ` +
      `no coinciden con la tara total (${fmtKg(tara)} kg).`
    );
  }
  return null;
}

/** Misma identidad para una salida enviada y para la fila que la RPC insertó. */
const claveSalida = (producto: string | null | undefined, lote: string | null | undefined, bruto: number, tara: number): string =>
  `${producto ?? ''}|${lote ?? ''}|${redondearKg(bruto).toFixed(3)}|${redondearKg(tara).toFixed(3)}`;

export interface AsignacionTarasSalida {
  id: string;
  tarasDetalle: NonNullable<ReturnType<typeof tarasDetalleARpc>>;
}

/** Orden estable de inserción: created_at y luego id (las salidas de una misma RPC comparten created_at). */
function ordenarFilasEstable(filas: ReadonlyArray<FilaSalidaBd>): FilaSalidaBd[] {
  return [...filas].sort((a, b) => {
    const porFecha = (a.created_at ?? '').localeCompare(b.created_at ?? '');
    return porFecha !== 0 ? porFecha : a.id.localeCompare(b.id);
  });
}

/** Las RPC de completar no reciben el desglose: después se empareja cada salida con su fila
 *  por material, lote, bruto y tara (una fila solo se usa una vez). Entre filas con la misma clave
 *  se respeta el orden de envío frente al orden estable (created_at, id): la i-ésima salida idéntica
 *  toma la i-ésima fila idéntica. Salidas sin desglose o sin fila que coincida se omiten. */
export function emparejarTarasConFilas(
  filas: ReadonlyArray<FilaSalidaBd>,
  salidas: ReadonlyArray<SalidaConTaras>
): AsignacionTarasSalida[] {
  const ordenadas = ordenarFilasEstable(filas);
  const usadas = new Set<string>();
  const asignaciones: AsignacionTarasSalida[] = [];
  for (const s of salidas) {
    const clave = claveSalida(s.productoId, s.loteDestinoId, s.pesoBruto, s.tara);
    const fila = ordenadas.find(f => !usadas.has(f.id) && claveSalida(f.producto_id, f.lote_destino_id, Number(f.peso_bruto), Number(f.tara)) === clave);
    if (!fila) continue;
    // Toda salida consume su fila (con o sin desglose) para que las idénticas no se crucen.
    usadas.add(fila.id);
    const detalle = tarasDetalleARpc(s.tarasDetalle);
    if (detalle) asignaciones.push({ id: fila.id, tarasDetalle: detalle });
  }
  return asignaciones;
}

/** id de salida -> desglose, a partir de filas con la columna taras_detalle. Omite las que no lo tienen
 *  y las que no cuadran con la tara de la fila (desglose obsoleto, p. ej. tras editar con llave).
 *  Sin `tara` en la fila no se puede comprobar y se devuelve tal cual. */
export function tarasDetalleDeSalidasBd(
  filas: ReadonlyArray<{ id: string; taras_detalle?: unknown; tara?: number | string | null }> | null | undefined
): Map<string, TaraDetallePublico[]> {
  const mapa = new Map<string, TaraDetallePublico[]>();
  for (const f of filas ?? []) {
    const detalle = tarasDetalleDesdeBd(f.taras_detalle);
    if (!detalle) continue;
    const tara = f.tara == null ? null : Number(f.tara);
    if (tara != null && Number.isFinite(tara) && !desgloseTaraCoincide(detalle, tara)) continue;
    mapa.set(f.id, detalle);
  }
  return mapa;
}
