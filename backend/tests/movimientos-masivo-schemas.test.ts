import { describe, it, expect } from 'vitest';
import { anularMasivoSchema, categoriaMasivaSchema, notaMasivaSchema } from '../src/schemas/movimientos-masivo.js';
import { MAX_MASIVO_CATEGORIA, MAX_MASIVO_POR_ITEM } from '../src/utils/movimientos-masivo.js';

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const REQ = uuid(999999);
const ids = (cantidad: number): string[] => Array.from({ length: cantidad }, (_, i) => uuid(i + 1));

describe('anularMasivoSchema', () => {
  const base = { clientRequestId: REQ, ids: ids(3), motivo: 'Registrados por error' };

  it('acepta un lote válido', () => {
    expect(anularMasivoSchema.safeParse(base).success).toBe(true);
  });

  it('rechaza un lote vacío', () => {
    expect(anularMasivoSchema.safeParse({ ...base, ids: [] }).success).toBe(false);
  });

  it('rechaza más del tope', () => {
    expect(anularMasivoSchema.safeParse({ ...base, ids: ids(MAX_MASIVO_POR_ITEM) }).success).toBe(true);
    expect(anularMasivoSchema.safeParse({ ...base, ids: ids(MAX_MASIVO_POR_ITEM + 1) }).success).toBe(false);
  });

  it('rechaza ids que no son UUID', () => {
    expect(anularMasivoSchema.safeParse({ ...base, ids: [uuid(1), 'no-es-uuid'] }).success).toBe(false);
    expect(anularMasivoSchema.safeParse({ ...base, ids: ["1' or 1=1"] }).success).toBe(false);
  });

  it('rechaza duplicados, también si cambian las mayúsculas', () => {
    expect(anularMasivoSchema.safeParse({ ...base, ids: [uuid(1), uuid(1)] }).success).toBe(false);
    const mayus = '0000000A-0000-4000-8000-000000000001';
    expect(anularMasivoSchema.safeParse({ ...base, ids: [mayus, mayus.toLowerCase()] }).success).toBe(false);
  });

  it('normaliza los ids a minúsculas', () => {
    const r = anularMasivoSchema.parse({ ...base, ids: ['0000000A-0000-4000-8000-000000000001'] });
    expect(r.ids).toEqual(['0000000a-0000-4000-8000-000000000001']);
  });

  it('el motivo es obligatorio (también con solo espacios) y tiene tope', () => {
    expect(anularMasivoSchema.safeParse({ ...base, motivo: '   ' }).success).toBe(false);
    expect(anularMasivoSchema.safeParse({ ...base, motivo: undefined }).success).toBe(false);
    expect(anularMasivoSchema.safeParse({ ...base, motivo: 'x'.repeat(301) }).success).toBe(false);
  });

  it('exige clientRequestId (UUID) para que un doble envío no repita el lote', () => {
    expect(anularMasivoSchema.safeParse({ ...base, clientRequestId: undefined }).success).toBe(false);
    expect(anularMasivoSchema.safeParse({ ...base, clientRequestId: 'abc' }).success).toBe(false);
  });

  it('rechaza campos de más: no hay llave, monto, cuenta ni fecha en masa', () => {
    for (const extra of [{ llaveEdicion: 'ABC' }, { monto: 1 }, { bancaId: uuid(5) }, { fecha: '2026-11-11' }]) {
      expect(anularMasivoSchema.safeParse({ ...base, ...extra }).success, JSON.stringify(extra)).toBe(false);
    }
  });
});

describe('categoriaMasivaSchema', () => {
  const base = { clientRequestId: REQ, ids: ids(2), categoriaId: uuid(77) };

  it('acepta una categoría o null (quitarla)', () => {
    expect(categoriaMasivaSchema.safeParse(base).success).toBe(true);
    expect(categoriaMasivaSchema.safeParse({ ...base, categoriaId: null }).success).toBe(true);
  });

  it('exige decidir la categoría: omitirla no es quitarla', () => {
    expect(categoriaMasivaSchema.safeParse({ ...base, categoriaId: undefined }).success).toBe(false);
    expect(categoriaMasivaSchema.safeParse({ ...base, categoriaId: 'x' }).success).toBe(false);
  });

  it('tiene su propio tope (100)', () => {
    expect(categoriaMasivaSchema.safeParse({ ...base, ids: ids(MAX_MASIVO_CATEGORIA) }).success).toBe(true);
    expect(categoriaMasivaSchema.safeParse({ ...base, ids: ids(MAX_MASIVO_CATEGORIA + 1) }).success).toBe(false);
  });

  it('rechaza campos de más', () => {
    expect(categoriaMasivaSchema.safeParse({ ...base, monto: 5 }).success).toBe(false);
  });
});

describe('notaMasivaSchema', () => {
  const base = { clientRequestId: REQ, ids: ids(2), nota: 'Pago de viáticos' };

  it('acepta una nota y la recorta', () => {
    expect(notaMasivaSchema.parse({ ...base, nota: '  hola  ' }).nota).toBe('hola');
  });

  it('rechaza nota vacía o de más de 200 caracteres', () => {
    expect(notaMasivaSchema.safeParse({ ...base, nota: '  ' }).success).toBe(false);
    expect(notaMasivaSchema.safeParse({ ...base, nota: 'x'.repeat(201) }).success).toBe(false);
  });

  it('usa el tope por ítem (50) y rechaza campos de más', () => {
    expect(notaMasivaSchema.safeParse({ ...base, ids: ids(MAX_MASIVO_POR_ITEM + 1) }).success).toBe(false);
    expect(notaMasivaSchema.safeParse({ ...base, referencia: 'x' }).success).toBe(false);
  });
});
