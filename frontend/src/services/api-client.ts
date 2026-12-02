import { claveOperacion, localOperacion, sesionOperacion } from '../lib/operacion-galpon';
import { borrarTodosLosBorradores } from '../lib/borrador';
import { reportarResultadoRed } from '../lib/offline/conexion';
import { iniciarTrabajoEnVuelo } from '../lib/trabajo-en-vuelo';
import { API_URL } from '../lib/api-url';

export { esErrorDeRed } from '../lib/offline/conexion';

const TOKEN_KEY = 'pronoia_token';

export function guardarSesionDeGalpon(id: string, token: string): void {
  const clave = claveOperacion(TOKEN_KEY, id);
  const [activo, otro] = tokenEsDeSesion() ? [sessionStorage, localStorage] : [localStorage, sessionStorage];
  activo.setItem(clave, token);
  otro.removeItem(clave);
}

export function getToken(): string | null {
  return localOperacion.getItem(TOKEN_KEY) ?? sesionOperacion.getItem(TOKEN_KEY);
}

/** `remember=true` (default) persiste el token entre sesiones del navegador
 *  (localStorage). `remember=false` lo guarda solo para la pestaña actual
 *  (sessionStorage), para el checkbox "Recordarme" del login. */
export function setToken(token: string, remember = true): void {
  const [activo, otro] = remember ? [localOperacion, sesionOperacion] : [sesionOperacion, localOperacion];
  activo.setItem(TOKEN_KEY, token);
  otro.removeItem(TOKEN_KEY);
}

/** true si la sesión es solo de esta pestaña (token en sesionOperacion, el usuario
 *  no marcó "Recordarme"): sus borradores de formularios también deben serlo. */
export function tokenEsDeSesion(): boolean {
  return localOperacion.getItem(TOKEN_KEY) === null && sesionOperacion.getItem(TOKEN_KEY) !== null;
}

/** Cierra la sesión local quitando SOLO el token. No toca borradores de formularios, fotos ni la cola de
 *  pendientes: eso es trabajo del usuario que nunca se pierde por cerrar o vencer la sesión. El borrado
 *  de borradores es explícito (ver `borrarBorradoresLocales`) y siempre con confirmación. */
export function clearToken(): void {
  localOperacion.removeItem(TOKEN_KEY);
  sesionOperacion.removeItem(TOKEN_KEY);
}

/** Borra los borradores de formularios (y sus fotos) de este equipo. Solo tras confirmación explícita. */
export function borrarBorradoresLocales(): void {
  borrarTodosLosBorradores();
}

export class ApiError extends Error {
  status: number;
  /** El servidor indicó que la operación original sigue en curso y debe reintentarse (409 de idempotencia: NO es un rechazo). */
  reintentar: boolean;
  constructor(message: string, status: number, reintentar = false) {
    super(message);
    this.status = status;
    this.reintentar = reintentar;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  auth?: boolean;
  /** Corta la petición si no responde a tiempo (el error resultante es de red: `esErrorDeRed`). */
  timeoutMs?: number;
}

export async function apiFetch<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  return pedir<T>(path, opts, opts.auth !== false ? getToken() : null);
}

/** Una lectura de informes usa la sesión de origen recibida y prescinde de la caché local. */
export function leerInforme<T>(path: string, token: string | null): Promise<T> {
  return pedir<T>(path, {}, token ?? getToken());
}

async function pedir<T>(path: string, opts: RequestOptions, token: string | null): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const resp = await enviar(`${API_URL}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  }, opts.timeoutMs);

  const text = await resp.text();
  const data = text ? safeParse(text) : null;

  if (!resp.ok) {
    const body = data as
      | { error?: string; reintentar?: boolean; detalles?: Array<{ campo?: string; mensaje?: string }> }
      | null;
    let msg = body?.error ?? `Error ${resp.status}`;
    if (body?.detalles?.length) {
      const dets = body.detalles
        .map(d => (d.campo && d.campo !== '(raíz)' ? `${d.campo}: ${d.mensaje}` : d.mensaje))
        .filter(Boolean)
        .join(' · ');
      if (dets) msg = `${msg} (${dets})`;
    }
    throw new ApiError(msg, resp.status, body?.reintentar === true);
  }

  return data as T;
}

/** fetch con timeout opcional. Informa al monitor de conexión: un fallo de red lo marca sin conexión al
 *  instante; cualquier respuesta HTTP (aunque sea 4xx) lo marca en línea. */
async function enviar(url: string, init: RequestInit, timeoutMs?: number): Promise<Response> {
  // Las peticiones que escriben cuentan como envío en vuelo: la app no se recarga a mitad.
  const terminarEnvio = init.method && init.method !== 'GET' ? iniciarTrabajoEnVuelo('envio') : null;
  const control = timeoutMs ? new AbortController() : null;
  const temporizador = control ? setTimeout(() => control.abort(), timeoutMs) : null;
  try {
    const resp = await fetch(url, control ? { ...init, signal: control.signal } : init);
    reportarResultadoRed(![502, 503, 504].includes(resp.status));
    return resp;
  } catch (err) {
    reportarResultadoRed(false);
    throw err;
  } finally {
    if (temporizador) clearTimeout(temporizador);
    terminarEnvio?.();
  }
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
