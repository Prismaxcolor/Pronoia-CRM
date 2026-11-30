import { escaparHtml, formatearFechaLocal, formatearNumero } from './grupo-formato.js';
import { logger } from './logger.js';

/**
 * Reporte de Telegram de las tomas físicas de inventario: funciones puras que arman el texto
 * (HTML de Telegram) y lo reparten en mensajes que caben en el límite de 4096 caracteres.
 */

/** Telegram admite 4096; margen para el sufijo "(i/n)" y para que ningún proxy lo recorte. */
export const LIMITE_MENSAJE_REPORTE = 3_500;
const MAX_NOMBRE = 60;
/** Espacio del sufijo " (99/99)". */
const RESERVA_SUFIJO = 12;
/** Tope (antes de escapar) del texto con todas las categorías del encabezado. */
const MAX_CATEGORIAS_TEXTO = 200;
/** Telegram limita ~20 mensajes por minuto por grupo: un reporte nunca pasa de aquí (incluido el aviso de truncado). */
export const MAX_MENSAJES_REPORTE = 15;
/** Pausa entre mensajes del mismo reporte, para no rozar el límite de Telegram. */
export const PAUSA_ENTRE_MENSAJES_MS = 250;
/** Tiempo total máximo de un envío; pasado esto se detiene y se informa lo que salió. */
export const DEADLINE_ENVIO_MS = 45_000;

export interface LineaReporte {
  /** null en líneas "por lote completo" (PCB, PGM). */
  productoNombre: string | null;
  loteNombre: string | null;
  stockTeorico: number;
  stockReal: number;
  diferencia: number;
  cantidadPesajes: number;
}

export interface TomaReporte {
  codigo: string;
  estado: 'abierta' | 'cerrada' | 'cancelada';
  almacenNombre: string | null;
  alcance: 'categoria' | 'lote';
  categoriaNombres: string[];
  descripcion: string | null;
  abiertaPorNombre: string | null;
  abiertaEn: string;
  lineas: ReadonlyArray<LineaReporte>;
}

const ETIQUETA_ESTADO: Record<TomaReporte['estado'], string> = {
  abierta: 'Abierta',
  cerrada: 'Cerrada',
  cancelada: 'Cancelada',
};

const kg = (n: number): string => `${formatearNumero(n)} kg`;
const kgConSigno = (n: number): string => `${n > 0 ? '+' : ''}${formatearNumero(n)} kg`;

function recortarTexto(texto: string, max: number): string {
  const limpio = texto.replace(/\s+/g, ' ').trim();
  return limpio.length > max ? `${limpio.slice(0, max - 1)}…` : limpio;
}

const recortarNombre = (texto: string): string => recortarTexto(texto, MAX_NOMBRE);

/** Campo de texto libre del encabezado: recortado y escapado (en ese orden, para no cortar una entidad HTML). */
const campo = (texto: string | null | undefined): string => escaparHtml(recortarNombre(texto ?? '—'));

function textoCategorias(categorias: ReadonlyArray<string>): string {
  return escaparHtml(recortarTexto(categorias.map(recortarNombre).join(', '), MAX_CATEGORIAS_TEXTO));
}

function etiquetaLinea(l: LineaReporte): string {
  if (l.productoNombre) {
    return l.loteNombre ? `${l.productoNombre} · ${l.loteNombre}` : l.productoNombre;
  }
  return `${l.loteNombre ?? '—'} (lote completo)`;
}

function textoLinea(l: LineaReporte): string {
  const contada = l.cantidadPesajes > 0;
  const base = `${contada ? '✅' : '⬜'} ${escaparHtml(recortarNombre(etiquetaLinea(l)))} — esperado ${kg(l.stockTeorico)}`;
  if (!contada) return base;
  return `${base} · contado ${kg(l.stockReal)} (${kgConSigno(l.diferencia)})`;
}

function cabeceraToma(t: TomaReporte, zona: string): string[] {
  const nombreAlcance = t.alcance === 'lote' ? 'Por lote' : 'Por categoría';
  const lineas = [
    `📋 <b>Toma física ${campo(t.codigo)}</b> · ${ETIQUETA_ESTADO[t.estado]}`,
    `🏭 Almacén: ${campo(t.almacenNombre)}`,
    `🎯 Alcance: ${nombreAlcance}${t.categoriaNombres.length > 0 ? ` · ${textoCategorias(t.categoriaNombres)}` : ''}`,
  ];
  if (t.descripcion) lineas.push(`📝 ${campo(t.descripcion)}`);
  lineas.push(`👤 Abierta por ${campo(t.abiertaPorNombre)} · 🕒 ${formatearFechaLocal(new Date(t.abiertaEn), zona)}`);
  return lineas;
}

function resumenToma(t: TomaReporte): string[] {
  const contadas = t.lineas.filter(l => l.cantidadPesajes > 0).length;
  const esperado = t.lineas.reduce((acc, l) => acc + l.stockTeorico, 0);
  const rotulo = t.alcance === 'lote' ? 'Lotes' : 'Productos';
  return [
    `Contados: ${contadas} de ${t.lineas.length} · Total esperado: ${kg(esperado)}`,
    '',
    t.lineas.length > 0
      ? `<b>${rotulo} a inventariar (${t.lineas.length})</b>`
      : '<i>Sin productos ni lotes en el alcance de esta toma.</i>',
  ];
}

/** Reparte líneas ya armadas en páginas que, junto con su encabezado, no pasan el límite. */
function paginar(encabezado: string[], lineas: string[], limite: number): string[][] {
  const largo = (ls: string[]): number => ls.join('\n').length;
  const paginas: string[][] = [];
  let actual: string[] = [];
  for (const linea of lineas) {
    const candidata = [...actual, linea];
    if (actual.length > 0 && largo([...encabezado, ...candidata]) > limite) {
      paginas.push(actual);
      actual = [linea];
    } else {
      actual = candidata;
    }
  }
  paginas.push(actual);
  return paginas;
}

function mensajesDeToma(t: TomaReporte, zona: string): string[] {
  const cabecera = [...cabeceraToma(t, zona), ...resumenToma(t)];
  const lineas = t.lineas.map(textoLinea);
  const continuacion = [`📋 <b>Toma física ${campo(t.codigo)}</b> · continuación`];
  const limite = LIMITE_MENSAJE_REPORTE - RESERVA_SUFIJO;
  const [primera, ...resto] = paginar(cabecera, lineas, limite);
  const paginas = [[...cabecera, ...(primera ?? [])]];
  const restoPaginas = resto.length > 0 ? paginar(continuacion, resto.flat(), limite) : [];
  return [...paginas, ...restoPaginas.map(p => [...continuacion, ...p])].map(p => p.join('\n'));
}

/** Resumen de varias tomas: se pagina como cualquier lista para que, con muchas tomas, ningún mensaje pase el límite. */
function mensajesResumen(tomas: ReadonlyArray<TomaReporte>): string[] {
  const titulo = `📋 <b>Reporte de ${tomas.length} tomas físicas de inventario</b>`;
  const items = tomas.map(t => `• ${campo(t.codigo)} — ${campo(t.almacenNombre)} (${t.lineas.length} por inventariar)`);
  const [primera, ...resto] = paginar([titulo], items, LIMITE_MENSAJE_REPORTE - RESERVA_SUFIJO);
  return [[titulo, ...(primera ?? [])], ...resto.map(p => [titulo, ...p])].map(p => p.join('\n'));
}

const esLineaDeLote = (linea: string): boolean => linea.startsWith('✅') || linea.startsWith('⬜');

/** Deja a lo sumo MAX_MENSAJES_REPORTE mensajes; el último es el aviso de cuántas líneas quedaron fuera. */
function limitarMensajes(mensajes: string[]): string[] {
  if (mensajes.length <= MAX_MENSAJES_REPORTE) return mensajes;
  const omitidos = mensajes.slice(MAX_MENSAJES_REPORTE - 1);
  const lineasOmitidas = omitidos.flatMap(m => m.split('\n')).filter(esLineaDeLote).length;
  const faltan = lineasOmitidas > 0 ? `${lineasOmitidas} líneas` : `${omitidos.length} mensajes`;
  return [
    ...mensajes.slice(0, MAX_MENSAJES_REPORTE - 1),
    `⚠️ <b>Reporte truncado:</b> faltan ${faltan}; revisa el resto en el sistema`,
  ];
}

/** Agrega " (i/n)" a la primera línea de cada mensaje cuando el reporte tiene más de uno. */
function numerarPartes(mensajes: string[]): string[] {
  if (mensajes.length < 2) return mensajes;
  return mensajes.map((m, i) => {
    const corte = m.indexOf('\n');
    const sufijo = ` (${i + 1}/${mensajes.length})`;
    return corte === -1 ? `${m}${sufijo}` : `${m.slice(0, corte)}${sufijo}${m.slice(corte)}`;
  });
}

/**
 * Arma los mensajes (HTML de Telegram, listos para enviar en orden) del reporte de tomas físicas.
 * Cada toma lleva su encabezado y la lista de lotes o productos a inventariar con lo esperado.
 */
export function armarMensajesReporte(tomas: ReadonlyArray<TomaReporte>, zona: string): string[] {
  if (tomas.length === 0) return ['📋 <b>No hay tomas físicas abiertas</b> para reportar.'];
  const mensajes = tomas.flatMap(t => mensajesDeToma(t, zona));
  return numerarPartes(limitarMensajes(tomas.length > 1 ? [...mensajesResumen(tomas), ...mensajes] : mensajes));
}

export interface ResultadoEnvioReporte {
  enviados: number;
  total: number;
  ok: boolean;
  /** Por qué se cortó antes de terminar: un mensaje falló o se agotó el tiempo total. Ausente si todo salió. */
  corte?: 'fallo' | 'tiempo';
}

export interface OpcionesEnvioReporte {
  pausaMs?: number;
  deadlineMs?: number;
  /** Inyectables para que las pruebas no esperen. */
  dormir?: (ms: number) => Promise<void>;
  ahora?: () => number;
}

const dormirReal = (ms: number): Promise<void> => new Promise(resolve => { setTimeout(resolve, ms); });

async function enviarUno(texto: string, enviar: (texto: string) => Promise<boolean>, indice: number, total: number): Promise<boolean> {
  try {
    return await enviar(texto);
  } catch (err) {
    logger.warn({ evento: 'toma_fisica_reporte_mensaje_error', indice: indice + 1, total, mensaje: err instanceof Error ? err.message : String(err) });
    return false;
  }
}

/**
 * Envía los mensajes uno tras otro (el orden importa), con una pausa corta entre ellos, y se detiene en el
 * primer fallo o al agotarse el tiempo total para no dejar partes sueltas ni colgar la petición.
 * Nunca lanza: un error de red cuenta como fallo (queda en el log con su contexto).
 */
export async function enviarMensajesEnOrden(
  mensajes: ReadonlyArray<string>,
  enviar: (texto: string) => Promise<boolean>,
  opciones: OpcionesEnvioReporte = {},
): Promise<ResultadoEnvioReporte> {
  const { pausaMs = PAUSA_ENTRE_MENSAJES_MS, deadlineMs = DEADLINE_ENVIO_MS, dormir = dormirReal, ahora = Date.now } = opciones;
  const inicio = ahora();
  let enviados = 0;
  for (const [indice, texto] of mensajes.entries()) {
    if (indice > 0) await dormir(pausaMs);
    if (ahora() - inicio >= deadlineMs) return { enviados, total: mensajes.length, ok: false, corte: 'tiempo' };
    if (!(await enviarUno(texto, enviar, indice, mensajes.length))) return { enviados, total: mensajes.length, ok: false, corte: 'fallo' };
    enviados += 1;
  }
  return { enviados, total: mensajes.length, ok: true };
}
