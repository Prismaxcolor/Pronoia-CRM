import { localOperacion } from '../../../lib/operacion-galpon';
/**
 * Máquina de estados PURA de los intentos de envío del modal "+" (sin React). TOCA DINERO: decide cuándo se conserva el
 * `clientRequestId` (para que el servidor deduplique) y cuándo se puede rotar sin riesgo de duplicar un movimiento.
 * Se prueba en backend/tests/wallet-formulario-intentos.test.ts.
 *
 * Regla de oro: si un envío pudo llegar al servidor y no sabemos cómo terminó ("en duda"), el id NO cambia y el formulario
 * queda congelado hasta que haya ÉXITO confirmado (incluida una respuesta repetida) o la persona DESCARTE conscientemente.
 * El id solo rota tras un rechazo claro de validación (400, 404, 422) cuando NO hay duda pendiente.
 */
import type { EntradaEnvio } from './enviar-movimiento';

/** Lo que viaja en un envío salvo las fotos: se congela al quedar en duda para que un reintento mande EXACTAMENTE lo mismo. */
export type CuerpoEnvio = Omit<EntradaEnvio, 'comprobantes' | 'urlsPrevias'>;

export interface EstadoIntento {
  /** clientRequestId vigente. */
  id: string;
  /** Algún intento con este id pudo llegar al servidor y no se sabe cómo terminó. */
  enDuda: boolean;
  /** Edición congelada: solo se puede reintentar el MISMO payload o descartar. */
  bloqueado: boolean;
  /** Hay un envío en curso: una segunda pulsación se ignora. */
  enVuelo: boolean;
  /** URLs de comprobantes ya subidas en un intento en duda: se reutilizan (no se sube de nuevo ni se mandan URLs distintas con el mismo id). */
  urls: string[] | null;
  /** Cuerpo EXACTO del primer intento en duda (campos del movimiento, sin fotos): los reintentos lo reutilizan tal cual aunque se refresquen las tasas. */
  cuerpo: CuerpoEnvio | null;
}

export type EntradaIntento =
  | { tipo: 'iniciar' }
  /** Creado, o respuesta repetida del servidor (la operación ya existía): ambos son éxito confirmado. */
  | { tipo: 'exito' }
  /** Sin respuesta (red, tiempo agotado), 5xx/408, 409 "en proceso" o una respuesta de éxito sin movimiento. */
  | { tipo: 'desconocido'; urls?: string[]; cuerpo?: CuerpoEnvio }
  /** El servidor respondió con un rechazo 4xx (la operación NO se creó con este intento). */
  | { tipo: 'rechazo'; status?: number; urls?: string[] }
  /** Falló la subida de comprobantes: no se envió nada. */
  | { tipo: 'fallo-subida'; urls?: string[] }
  | { tipo: 'descartar' };

export const estadoInicialIntento = (id: string): EstadoIntento => ({ id, enDuda: false, bloqueado: false, enVuelo: false, urls: null, cuerpo: null });

/** Rechazos que son claramente de validación: con ellos (y sin duda previa) el siguiente intento es una operación nueva. */
export const ESTADOS_DE_VALIDACION: readonly number[] = [400, 404, 422];

/** ¿Se puede empezar un envío? Falso mientras haya otro en curso. */
export const puedeIniciar = (e: EstadoIntento): boolean => !e.enVuelo;

function tras(e: EstadoIntento, entrada: Exclude<EntradaIntento, { tipo: 'iniciar' | 'exito' | 'descartar' }>, nuevoId: () => string): EstadoIntento {
  const libre = { ...e, enVuelo: false };
  switch (entrada.tipo) {
    case 'desconocido':
      return { ...libre, enDuda: true, bloqueado: true, urls: entrada.urls ?? e.urls, cuerpo: e.cuerpo ?? entrada.cuerpo ?? null };
    case 'fallo-subida':
      // Nada salió: con duda previa sigue todo igual; sin ella se puede corregir y reintentar con el mismo id.
      return e.enDuda ? libre : { ...libre, bloqueado: false };
    case 'rechazo':
      if (e.enDuda) return libre; // 401, 403, 429, 400…: no prueban que el intento en duda no se guardara
      return entrada.status !== undefined && ESTADOS_DE_VALIDACION.includes(entrada.status)
        ? estadoInicialIntento(nuevoId())
        : { ...libre, bloqueado: false };
  }
}

/** Siguiente estado. `nuevoId` solo se llama cuando de verdad hay que rotar el id (rechazo de validación sin duda) o al descartar. */
export function transicionIntento(e: EstadoIntento, entrada: EntradaIntento, nuevoId: () => string): EstadoIntento {
  switch (entrada.tipo) {
    case 'iniciar':
      return e.enVuelo ? e : { ...e, enVuelo: true };
    case 'exito':
      return estadoInicialIntento(e.id);
    case 'descartar':
      return estadoInicialIntento(nuevoId());
    default:
      return tras(e, entrada, nuevoId);
  }
}

/** Resultado de enviarMovimiento -> entrada de la máquina (solo fallos). */
export interface FalloClasificable {
  desconocido: boolean;
  cuerpo?: CuerpoEnvio;
  status?: number;
  subida?: boolean;
  urls?: string[];
}

export function entradaDeFallo(f: FalloClasificable): EntradaIntento {
  if (f.subida) return { tipo: 'fallo-subida', urls: f.urls };
  if (f.desconocido) return { tipo: 'desconocido', urls: f.urls, cuerpo: f.cuerpo };
  return { tipo: 'rechazo', status: f.status, urls: f.urls };
}

// ---------------------------------------------------------------------------------------------------------------------
// Duda persistida: si se cierra el modal con un envío en duda, al reabrirlo se avisa antes de permitir un duplicado silencioso
// ---------------------------------------------------------------------------------------------------------------------

export interface AlmacenDuda {
  getItem(clave: string): string | null;
  setItem(clave: string, valor: string): void;
  removeItem(clave: string): void;
}

export interface DudaGuardada {
  /** Epoch ms del momento de la duda (o de iniciar el envío). */
  en: number;
  /** 'en-vuelo': el envío salió y aún no hay resultado (si la página muere aquí, queda esta marca); 'duda': hubo un resultado desconocido. */
  fase?: 'en-vuelo' | 'duda';
  /** clientRequestId del intento (sin payload ni URLs). */
  id?: string;
  /** "Gasto de $100,00": para que la persona reconozca cuál fue. */
  resumen: string;
}

/** Cuánto vale el aviso: pasado este tiempo se asume que ya revisó o que ya no importa. */
export const CADUCIDAD_DUDA_MS = 30 * 60 * 1000;
const CLAVE_DUDA = 'pronoia.formulario.envio-en-duda';
const claveDuda = (usuarioId: string): string => `${CLAVE_DUDA}.${usuarioId}`;

export function guardarDuda(almacen: AlmacenDuda | null, usuarioId: string | undefined, duda: DudaGuardada): void {
  if (!almacen || !usuarioId) return;
  try {
    almacen.setItem(claveDuda(usuarioId), JSON.stringify(duda));
  } catch {
    // Sin almacenamiento: el aviso al reabrir no estará, pero el formulario sigue protegido mientras esté abierto.
  }
}

export function leerDudaReciente(almacen: AlmacenDuda | null, usuarioId: string | undefined, ahora: number): DudaGuardada | null {
  if (!almacen || !usuarioId) return null;
  try {
    const crudo = almacen.getItem(claveDuda(usuarioId));
    const dato: unknown = crudo ? JSON.parse(crudo) : null;
    if (typeof dato !== 'object' || dato === null) return null;
    const { en, resumen, fase, id } = dato as Record<string, unknown>;
    if (typeof en !== 'number' || typeof resumen !== 'string' || !Number.isFinite(en)) return null;
    const edad = ahora - en;
    if (edad < 0 || edad > CADUCIDAD_DUDA_MS) return null;
    return {
      en, resumen,
      ...(fase === 'en-vuelo' || fase === 'duda' ? { fase } : {}),
      ...(typeof id === 'string' ? { id } : {}),
    };
  } catch {
    return null;
  }
}

export function borrarDuda(almacen: AlmacenDuda | null, usuarioId: string | undefined): void {
  if (!almacen || !usuarioId) return;
  try {
    almacen.removeItem(claveDuda(usuarioId));
  } catch {
    // Sin almacenamiento: nada que borrar.
  }
}

/** Cuerpo del primer envío en duda si lo hay; si no, el recién armado. Evita que una tasa o comisión refrescada cambie un reintento. */
export function cuerpoParaEnviar(e: EstadoIntento, nuevo: CuerpoEnvio): CuerpoEnvio {
  return e.enDuda && e.cuerpo ? e.cuerpo : nuevo;
}

/** Ejecuta efectos secundarios de un éxito ya confirmado (aviso, cierre, recordar cuenta…): ninguno puede lanzar ni frenar a los demás. */
export function ejecutarSinFallar(acciones: ReadonlyArray<() => void>): void {
  for (const accion of acciones) {
    try {
      accion();
    } catch {
      // El movimiento YA está guardado: un fallo de presentación nunca debe reclasificarlo como dudoso.
    }
  }
}

/** localOperacion (sobrevive a recargar o cerrar la pestaña) si existe y funciona; null en SSR o con el sitio bloqueado. */
export function almacenPersistente(): AlmacenDuda | null {
  try {
    return typeof localStorage === 'undefined' ? null : localOperacion;
  } catch {
    return null;
  }
}

export const TEXTO_CONFIRMAR_DESCARTE = 'Puede haberse registrado: revisa Registros antes de intentar de nuevo. ¿Descartar el formulario de todos modos?';

/** Aviso al reabrir el modal con una duda reciente. */
export function textoDudaPrevia(d: DudaGuardada, ahora: number): string {
  const minutos = Math.max(0, Math.round((ahora - d.en) / 60_000));
  const cuando = minutos < 1 ? 'hace un momento' : `hace ${minutos} min`;
  return `Un envío anterior (${d.resumen}) quedó en duda ${cuando}: puede haberse registrado. Revisa Registros antes de crear otro para no duplicarlo.`;
}
