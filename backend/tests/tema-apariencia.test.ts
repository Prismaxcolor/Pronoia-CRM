import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  CLAVE_APARIENCIA,
  COLOR_BARRA_OSCURA,
  aplicarTema,
  guardarPreferencia,
  leerPreferenciaGuardada,
  normalizarPreferenciaTema,
  razonContraste,
  resolverTema,
  type EntornoApariencia,
} from '../../frontend/src/lib/tema-apariencia';
import { COLOR_TEMA, type AlmacenTema } from '../../frontend/src/lib/tema-marca';

function almacen(inicial: Record<string, string> = {}): AlmacenTema & { datos: Record<string, string> } {
  const datos = { ...inicial };
  return {
    datos,
    getItem: k => datos[k] ?? null,
    setItem: (k, v) => { datos[k] = v; },
    removeItem: k => { delete datos[k]; },
  };
}

const almacenRoto: AlmacenTema = {
  getItem: () => { throw new Error('bloqueado'); },
  setItem: () => { throw new Error('bloqueado'); },
  removeItem: () => { throw new Error('bloqueado'); },
};

function entorno(sistemaOscuro: boolean, marca?: string): EntornoApariencia & { meta: { content: string } } {
  return {
    root: { dataset: marca ? { marca } : {} },
    meta: { content: COLOR_TEMA.verde },
    storage: null,
    sistemaOscuro: () => sistemaOscuro,
  };
}

describe('normalizarPreferenciaTema', () => {
  it('acepta los tres valores válidos', () => {
    for (const v of ['claro', 'oscuro', 'auto'] as const) expect(normalizarPreferenciaTema(v)).toBe(v);
  });
  it('vuelve a Claro con valores inválidos o ausentes', () => {
    for (const v of [undefined, null, '', 'dark', 'OSCURO', 1, {}]) expect(normalizarPreferenciaTema(v)).toBe('claro');
  });
});

describe('resolverTema', () => {
  it('claro y oscuro ignoran el sistema', () => {
    expect(resolverTema('claro', true)).toBe('light');
    expect(resolverTema('oscuro', false)).toBe('dark');
  });
  it('auto sigue al sistema', () => {
    expect(resolverTema('auto', true)).toBe('dark');
    expect(resolverTema('auto', false)).toBe('light');
  });
});

describe('persistencia', () => {
  it('lee lo guardado y degrada un valor corrupto a Claro', () => {
    expect(leerPreferenciaGuardada(almacen({ [CLAVE_APARIENCIA]: 'oscuro' }))).toBe('oscuro');
    expect(leerPreferenciaGuardada(almacen({ [CLAVE_APARIENCIA]: 'azul' }))).toBe('claro');
    expect(leerPreferenciaGuardada(almacen())).toBe('claro');
  });
  it('guarda en la clave de apariencia', () => {
    const a = almacen();
    expect(guardarPreferencia(a, 'auto')).toBe(true);
    expect(a.datos[CLAVE_APARIENCIA]).toBe('auto');
  });
  it('con almacenamiento no disponible no lanza y usa Claro', () => {
    expect(leerPreferenciaGuardada(almacenRoto)).toBe('claro');
    expect(leerPreferenciaGuardada(null)).toBe('claro');
    expect(guardarPreferencia(almacenRoto, 'oscuro')).toBe(false);
    expect(guardarPreferencia(null, 'oscuro')).toBe(false);
  });
});

describe('aplicarTema', () => {
  it('marca el documento y la barra del navegador en oscuro', () => {
    const e = entorno(false);
    expect(aplicarTema('oscuro', e)).toBe('dark');
    expect(e.root.dataset.theme).toBe('dark');
    expect(e.meta.content).toBe(COLOR_BARRA_OSCURA);
  });
  it('en claro la barra sigue el color de la marca (verde o azul)', () => {
    const verde = entorno(true);
    aplicarTema('claro', verde);
    expect(verde.root.dataset.theme).toBe('light');
    expect(verde.meta.content).toBe(COLOR_TEMA.verde);
    const azul = entorno(true, 'azul');
    aplicarTema('claro', azul);
    expect(azul.meta.content).toBe(COLOR_TEMA.azul);
  });
  it('auto toma el tema del sistema', () => {
    const e = entorno(true);
    expect(aplicarTema('auto', e)).toBe('dark');
  });
  it('tolera que no exista la etiqueta theme-color', () => {
    const e: EntornoApariencia = { root: { dataset: {} }, meta: null, storage: null, sistemaOscuro: () => false };
    expect(() => aplicarTema('oscuro', e)).not.toThrow();
  });
});

describe('razonContraste', () => {
  it('blanco sobre negro es 21 y es simétrica', () => {
    expect(razonContraste('#FFFFFF', '#000000')).toBeCloseTo(21, 5);
    expect(razonContraste('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
  });
  it('rechaza colores que no son #RRGGBB', () => {
    expect(() => razonContraste('rojo', '#000000')).toThrow();
  });
});

/** Lee los tokens hexadecimales del bloque oscuro de tema-oscuro.css. */
function tokensOscuros(): Record<string, string> {
  const css = readFileSync(resolve(__dirname, '../../frontend/src/tema-oscuro.css'), 'utf8');
  const bloque = css.slice(css.indexOf(":root[data-theme='dark'] {"));
  const tokens: Record<string, string> = {};
  for (const m of bloque.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9A-Fa-f]{6})\s*;/g)) tokens[m[1]] ??= m[2];
  return tokens;
}

describe('contraste WCAG AA del tema oscuro (texto normal >= 4.5)', () => {
  const t = tokensOscuros();
  const fondos = ['surface', 'surface-alt', 'surface-hover'];
  const textos = ['text-primary', 'text-secondary', 'text-muted', 'brand-600', 'brand-700', 'brand-800', 'w-positivo', 'w-negativo'];

  for (const fondo of fondos) {
    for (const texto of textos) {
      it(`${texto} sobre ${fondo}`, () => {
        expect(t[fondo], fondo).toBeDefined();
        expect(t[texto], texto).toBeDefined();
        expect(razonContraste(t[texto], t[fondo])).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  it('el texto de la marca sobre su tinte oscuro (brand-800 sobre brand-50) es legible', () => {
    expect(razonContraste(t['brand-800'], t['brand-50'])).toBeGreaterThanOrEqual(4.5);
  });
  it('el borde se distingue del fondo de la tarjeta', () => {
    expect(razonContraste(t['border-strong'], t['surface'])).toBeGreaterThanOrEqual(2);
  });
});

describe('texto blanco sobre fondos sólidos de marca (originales)', () => {
  it.each(['#1B6B3A', '#165A31', '#124927', '#0C3319'])('%s', color => {
    expect(razonContraste('#FFFFFF', color)).toBeGreaterThanOrEqual(4.5);
  });
});
