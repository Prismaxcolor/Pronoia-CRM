/**
 * Apariencia (claro / oscuro / automático) de toda la aplicación.
 * - El valor por defecto es Claro; "auto" sigue prefers-color-scheme del sistema.
 * - La preferencia se recuerda por dispositivo en localStorage (clave CLAVE_APARIENCIA) para pintarla antes
 *   del primer render (script mínimo en index.html, que debe mantenerse igual que `resolverTema`).
 * - El tema efectivo vive en <html data-theme="light|dark">; los colores oscuros están en tema-oscuro.css.
 * Lógica pura + un pequeño almacén suscribible (sin React; el hook está en hooks/use-tema-apariencia.ts).
 */
import { COLOR_TEMA, type AlmacenTema } from './tema-marca';

export type PreferenciaTema = 'claro' | 'oscuro' | 'auto';
export type TemaEfectivo = 'light' | 'dark';

export const CLAVE_APARIENCIA = 'pronoia.apariencia';
export const PREFERENCIA_POR_DEFECTO: PreferenciaTema = 'claro';
/** Color de la barra del navegador en modo oscuro (en claro sigue el color de la marca). */
export const COLOR_BARRA_OSCURA = '#12151A';

export const OPCIONES_APARIENCIA: ReadonlyArray<{ valor: PreferenciaTema; etiqueta: string }> = [
  { valor: 'claro', etiqueta: 'Claro' },
  { valor: 'oscuro', etiqueta: 'Oscuro' },
  { valor: 'auto', etiqueta: 'Automático (según el sistema)' },
];

export interface EntornoApariencia {
  root: { dataset: Record<string, string | undefined> };
  meta: { content: string } | null;
  storage: AlmacenTema | null;
  sistemaOscuro: () => boolean;
}

/** Cualquier valor desconocido o ausente vuelve al valor por defecto (Claro). */
export function normalizarPreferenciaTema(valor: unknown): PreferenciaTema {
  return valor === 'oscuro' || valor === 'auto' || valor === 'claro' ? valor : PREFERENCIA_POR_DEFECTO;
}

export function resolverTema(preferencia: PreferenciaTema, sistemaOscuro: boolean): TemaEfectivo {
  if (preferencia === 'oscuro') return 'dark';
  if (preferencia === 'auto') return sistemaOscuro ? 'dark' : 'light';
  return 'light';
}

export function leerPreferenciaGuardada(storage: AlmacenTema | null): PreferenciaTema {
  try {
    return normalizarPreferenciaTema(storage?.getItem(CLAVE_APARIENCIA));
  } catch {
    return PREFERENCIA_POR_DEFECTO;
  }
}

/** Guarda la preferencia; devuelve false si el almacenamiento no está disponible (igual queda aplicada en la sesión). */
export function guardarPreferencia(storage: AlmacenTema | null, preferencia: PreferenciaTema): boolean {
  try {
    if (!storage) return false;
    storage.setItem(CLAVE_APARIENCIA, preferencia);
    return true;
  } catch {
    return false;
  }
}

/** Pinta el tema efectivo en el documento y ajusta el color de la barra del navegador. */
export function aplicarTema(preferencia: PreferenciaTema, entorno: EntornoApariencia): TemaEfectivo {
  const tema = resolverTema(preferencia, entorno.sistemaOscuro());
  entorno.root.dataset.theme = tema;
  if (entorno.meta) {
    const marca = entorno.root.dataset.operacion === 'alcoven' ? COLOR_TEMA.alcoven
      : entorno.root.dataset.marca === 'azul' ? COLOR_TEMA.azul : COLOR_TEMA.verde;
    entorno.meta.content = tema === 'dark' ? COLOR_BARRA_OSCURA : marca;
  }
  return tema;
}

/** Contraste WCAG entre dos colores #RRGGBB (1 a 21). */
export function razonContraste(a: string, b: string): number {
  const [la, lb] = [luminancia(a), luminancia(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function luminancia(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`Color inválido: ${hex}`);
  const canales = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255);
  const [r, g, b] = canales.map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/* ---------- Almacén del navegador ---------- */

type Oyente = () => void;
const oyentes = new Set<Oyente>();
let preferenciaActual: PreferenciaTema | null = null;

function entornoNavegador(): EntornoApariencia {
  let storage: AlmacenTema | null;
  try {
    storage = window.localStorage;
  } catch {
    storage = null;
  }
  return {
    root: document.documentElement,
    meta: document.querySelector<HTMLMetaElement>('meta[name="theme-color"]'),
    storage,
    sistemaOscuro: () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches,
  };
}

export function obtenerPreferencia(): PreferenciaTema {
  if (preferenciaActual === null) preferenciaActual = leerPreferenciaGuardada(entornoNavegador().storage);
  return preferenciaActual;
}

export function suscribirPreferencia(oyente: Oyente): () => void {
  oyentes.add(oyente);
  return () => { oyentes.delete(oyente); };
}

function reaplicar(): void {
  aplicarTema(obtenerPreferencia(), entornoNavegador());
}

/** Cambia la preferencia, la recuerda y repinta la aplicación. */
export function establecerPreferencia(preferencia: PreferenciaTema): void {
  preferenciaActual = normalizarPreferenciaTema(preferencia);
  guardarPreferencia(entornoNavegador().storage, preferenciaActual);
  reaplicar();
  oyentes.forEach(o => o());
}

/** Aplica la preferencia guardada y sigue los cambios del sistema (modo automático). Llamar una vez al arrancar. */
export function iniciarTemaApariencia(): void {
  reaplicar();
  if (typeof window.matchMedia !== 'function') return;
  const consulta = window.matchMedia('(prefers-color-scheme: dark)');
  consulta.addEventListener('change', () => { if (obtenerPreferencia() === 'auto') reaplicar(); });
}

export const CLASE_ZONA_CLARA = 'forzar-claro';

export function temaOscuroActivo(): boolean {
  return document.documentElement.dataset.theme === 'dark';
}

/** Valor de una variable CSS dentro de una zona (p. ej. el color de superficie de la zona clara). */
export function variableDeZona(zona: Element, nombre: string, respaldo: string): string {
  return getComputedStyle(zona).getPropertyValue(nombre).trim() || respaldo;
}

/**
 * Las imágenes y exportaciones siempre salen en claro. Con la app en oscuro, copia `elemento` fuera de pantalla dentro
 * de una zona de tema claro (sin tocar lo que ve el usuario) y ejecuta `accion` con la copia y el color de fondo claro.
 * Con la app en claro, o si el elemento ya está en una zona clara, usa el elemento tal cual.
 */
export async function conCopiaEnTemaClaro<T>(elemento: HTMLElement, accion: (el: HTMLElement, fondo: string | null) => Promise<T>): Promise<T> {
  if (!temaOscuroActivo() || elemento.closest('.' + CLASE_ZONA_CLARA)) return accion(elemento, null);
  const zona = document.createElement('div');
  zona.className = CLASE_ZONA_CLARA;
  zona.setAttribute('aria-hidden', 'true');
  Object.assign(zona.style, { position: 'fixed', top: '0', left: '-100000px', pointerEvents: 'none', width: `${elemento.offsetWidth}px` });
  const copia = elemento.cloneNode(true) as HTMLElement;
  zona.append(copia);
  document.body.append(zona);
  try {
    return await accion(copia, variableDeZona(zona, '--color-surface-alt', '#F7F8FA'));
  } finally {
    zona.remove();
  }
}
