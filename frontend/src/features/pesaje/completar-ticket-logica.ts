import type { Producto, TicketPesaje } from '@shared/types/index.js';
import { etiquetaPesadaGlobal, pesadasGlobalesConUnidos } from '../../lib/ticket-documento';
import { faltantesFila, faltantesParaAgregar } from './pesaje-nuevo-logica';
import type { MaterialFila } from './material-fila';

/** Lógica pura de la pantalla "Completar ticket" (sin React ni red). */

export interface FotoPesoGlobal {
  clave: string;
  url: string;
  label: string;
}

/** Fotos de los pesos globales del ticket principal y de todos los tickets que se le unen. */
export function fotosPesosGlobalesCompletar(principal: TicketPesaje, unidos: readonly TicketPesaje[]): FotoPesoGlobal[] {
  const pesadas = pesadasGlobalesConUnidos({
    codigo: principal.codigo,
    fecha: principal.fecha,
    createdAt: principal.createdAt,
    pesajesGlobales: principal.pesajesGlobales ?? [],
    pesajesGlobalesUnidos: unidos.map(t => ({ ticketId: t.id, codigo: t.codigo, fecha: t.fecha, pesajes: t.pesajesGlobales ?? [] })),
  });
  const hayUnidos = unidos.length > 0;
  return pesadas.flatMap(({ pesada, codigo, indice, total }) =>
    pesada.fotos.map((url, i) => ({
      clave: `${codigo}-${pesada.id}-${i}`,
      url,
      label: etiquetaPesadaGlobal(hayUnidos, codigo, indice, total),
    })));
}

/** Un ítem está listo para avanzar con material, lote (si el material lo maneja), peso > 0 y foto. */
export function filaListaParaAvanzar(f: MaterialFila, productos: Producto[]): boolean {
  return faltantesFila(f, productos).length === 0;
}

/** Mensaje de lo que falta en el último ítem para pasar al siguiente; null si está completo. */
export function mensajeFaltantesAvanzar(filas: MaterialFila[], productos: Producto[]): string | null {
  const faltan = faltantesParaAgregar(filas, productos);
  return faltan.length === 0 ? null : `Para agregar otro material completa el actual. Falta: ${faltan.join(', ')}.`;
}
