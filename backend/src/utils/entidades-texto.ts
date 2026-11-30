/**
 * Texto para el motor de etiquetas por persona: normalización (acentos, mayúsculas, siglas con punto como
 * "P.S"), tokens, coincidencia por PALABRA completa (nunca por subcadena) y aliases derivados del nombre.
 * Puro: sin base de datos ni reloj. Diseño: L-etiquetas-por-persona-diseno.md §2.
 */

/** Tope de caracteres que se miran de una nota (acota el trabajo ante textos enormes). */
export const MAX_LARGO_TEXTO = 500;

/** Palabras que por sí solas no identifican a nadie: no generan alias de una palabra. */
const PALABRAS_VACIAS: ReadonlySet<string> = new Set([
  'DE', 'DEL', 'LA', 'LAS', 'LOS', 'EL', 'Y', 'E', 'EN', 'CON', 'POR', 'PARA', 'SAN', 'SANTA',
  'PROVEEDOR', 'PROV', 'CLIENTE', 'SOCIO', 'SR', 'SRA', 'SENOR', 'SENORA',
  'CORP', 'CORPORACION', 'CA', 'SA', 'LTDA', 'INC', 'COMPANIA', 'TRES', 'PUNTO', 'FIJO', 'CAJA',
]);

/** Palabras cortas muy comunes en las notas: nunca valen como siglas de un nombre. */
const PALABRAS_COMUNES_CORTAS: ReadonlySet<string> = new Set([
  'AL', 'A', 'SI', 'NO', 'LE', 'ME', 'SE', 'TE', 'YA', 'MI', 'SU', 'UN', 'UNA', 'LOS', 'LAS', 'MAS', 'ES', 'SON', 'QUE', 'PAGO', 'PS', 'CS',
]);

/** Mayúsculas, sin acentos ni eñes, sin puntuación; "P.S" y "P S" pasan a "PS"; espacios colapsados. */
export function normalizarTexto(texto: string | null | undefined): string {
  if (!texto) return '';
  const base = texto.slice(0, MAX_LARGO_TEXTO).normalize('NFD').replace(/\p{M}+/gu, '').toUpperCase();
  const sinPuntosDeSigla = base.replace(/\b([A-Z])\.\s*(?=[A-Z]\b)/g, '$1').replace(/\bP S\b/g, 'PS');
  return sinPuntosDeSigla.replace(/[^A-Z0-9]+/g, ' ').trim();
}

export function tokensDe(normalizado: string): string[] {
  return normalizado === '' ? [] : normalizado.split(' ');
}

const TIENE_DIGITO = /\d/;

/** Nota normalizada sin las palabras con números (montos, correlativos, fechas): la "huella" de un patrón. */
export function huellaDeNota(texto: string | null | undefined): string {
  return tokensDe(normalizarTexto(texto)).filter(t => !TIENE_DIGITO.test(t)).join(' ');
}

/** Posiciones (índices de token) donde la secuencia `alias` aparece completa y contigua dentro de `nota`. */
export function posicionesDeAlias(nota: readonly string[], alias: readonly string[]): number[] {
  if (alias.length === 0 || alias.length > nota.length) return [];
  const posiciones: number[] = [];
  for (let i = 0; i + alias.length <= nota.length; i += 1) {
    if (alias.every((t, k) => nota[i + k] === t)) posiciones.push(i);
  }
  return posiciones;
}

export function esPalabraVacia(token: string): boolean {
  return PALABRAS_VACIAS.has(token);
}

/** Quita lo que va entre paréntesis (apodo) y devuelve nombre sin apodo + apodos. */
function separarApodos(nombre: string): { sinApodo: string; apodos: string[] } {
  const apodos = [...nombre.matchAll(/\(([^)]+)\)/g)].map(m => normalizarTexto(m[1])).filter(a => a !== '');
  return { sinApodo: normalizarTexto(nombre.replace(/\([^)]*\)/g, ' ')), apodos };
}

export interface AliasDerivado {
  /** Tokens del alias, ya normalizados. */
  tokens: string[];
  /** 'completo' = nombre entero o apodo/sigla explícita de 2+ palabras; 'palabra' = un nombre suelto; 'sigla' = iniciales. */
  clase: 'completo' | 'palabra' | 'sigla';
}

const MIN_LARGO_PALABRA_SUELTA = 4;
const MAX_LARGO_SIGLA = 3;

/**
 * Aliases que el sistema deriva solo del nombre del catálogo: el nombre completo (con y sin apodo), el apodo,
 * cada nombre suelto de 4+ letras que no sea una palabra vacía, y las iniciales si el nombre tiene 2 o 3 palabras
 * significativas (p. ej. INSTITUTO ELECTRICO -> IE). No dependen de la base de datos.
 */
export function derivarAliases(nombre: string): AliasDerivado[] {
  const { sinApodo, apodos } = separarApodos(nombre);
  const salida: AliasDerivado[] = [];
  const vistos = new Set<string>();
  const agregar = (tokens: string[], clase: AliasDerivado['clase']): void => {
    const clave = tokens.join(' ');
    if (tokens.length === 0 || vistos.has(clave)) return;
    vistos.add(clave);
    salida.push({ tokens, clase });
  };
  const significativos = tokensDe(sinApodo).filter(t => !esPalabraVacia(t));
  const enteros = tokensDe(sinApodo);
  if (enteros.length > 1) agregar(enteros, 'completo');
  if (enteros.length === 1 && enteros[0].length >= 2) agregar(enteros, 'palabra');
  // Un apodo entre paréntesis puede ser un lugar ("PUNTO FIJO"): vale como una palabra suelta, nunca como nombre completo.
  for (const apodo of apodos) agregar(tokensDe(apodo), 'palabra');
  for (const t of significativos) {
    if (t.length >= MIN_LARGO_PALABRA_SUELTA && !TIENE_DIGITO.test(t)) agregar([t], 'palabra');
  }
  const sigla = significativos.map(t => t[0]).join('');
  // Unas iniciales que son una palabra común ("DE" de DAVID ESTRADA) darían falsos positivos en cualquier nota.
  if (significativos.length >= 2 && significativos.length <= MAX_LARGO_SIGLA && !esPalabraVacia(sigla) && !PALABRAS_COMUNES_CORTAS.has(sigla)) {
    agregar([sigla], 'sigla');
  }
  return salida;
}

const DISPARADORES_NOMBRE: ReadonlyArray<readonly string[]> = [
  ['PROVEEDOR'], ['PROV'], ['SR'], ['SRA'], ['SENOR'], ['SENORA'], ['SOCIO'], ['CLIENTE'],
  ['PRESTAMO', 'A'], ['PAGADO', 'A'], ['PAGO', 'A'], ['A', 'NOMBRE', 'DE'],
];
const CORTE_DE_NOMBRE: ReadonlySet<string> = new Set([
  'POR', 'PARA', 'DE', 'DEL', 'EN', 'CON', 'Y', 'VIAJE', 'LOS', 'LAS', 'LA', 'EL', 'SU', 'DESDE', 'HASTA',
  'FACTURA', 'FACT', 'NOMINA', 'CUENTA', 'SERVICIO', 'ALQUILER', 'COMPRA', 'PROVEEDOR', 'CLIENTE', 'SOCIO', 'PRESTAMO',
]);
const MAX_PALABRAS_NOMBRE = 3;
const MIN_LARGO_NOMBRE = 3;

/**
 * Nombres que parecen una persona ("PROVEEDOR PEDRO EJEMPLO", "PAGADO A SR LUIS PRUEBA") y NO coinciden con
 * ninguna palabra del catálogo (`palabrasConocidas`, normalizadas). El motor nunca los crea: solo los avisa para
 * que alguien con permiso decida si se agregan al catálogo.
 */
export function detectarNombresNoReconocidos(nota: readonly string[], palabrasConocidas: ReadonlySet<string>): string[] {
  const hallados = new Set<string>();
  for (let i = 0; i < nota.length; i += 1) {
    for (const disparador of DISPARADORES_NOMBRE) {
      if (!disparador.every((t, k) => nota[i + k] === t)) continue;
      const nombre: string[] = [];
      for (let j = i + disparador.length; j < nota.length && nombre.length < MAX_PALABRAS_NOMBRE; j += 1) {
        const t = nota[j];
        if (CORTE_DE_NOMBRE.has(t) || TIENE_DIGITO.test(t) || t.length < MIN_LARGO_NOMBRE) break;
        nombre.push(t);
      }
      if (nombre.length > 0 && !nombre.some(t => palabrasConocidas.has(t))) hallados.add(nombre.join(' '));
    }
  }
  return [...hallados];
}
