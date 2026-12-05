import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { desgloseTaraCoincide, taraDetalleSchema } from '../src/utils/taras-detalle.js';
import {
  emparejarTarasConFilas,
  errorTarasSalidas,
  tarasDetalleDeSalidasBd,
} from '../src/utils/transformacion-taras-salidas.js';

const saca = { tipo: 'tabla' as const, taraId: '11111111-1111-4111-8111-111111111111', nombre: 'Saca', cantidad: 2, kg: 1.2 };
const cesta = { tipo: 'manual' as const, nombre: 'Manual', kg: 0.5 };

describe('errorTarasSalidas', () => {
  it('acepta salidas sin desglose (compatibilidad con una sola tara)', () => {
    expect(errorTarasSalidas([{ pesoBruto: 10, tara: 1 }, { pesoBruto: 5, tara: 0, tarasDetalle: [] }])).toBeNull();
  });

  it('acepta un desglose cuya suma coincide con la tara total', () => {
    expect(errorTarasSalidas([{ pesoBruto: 10, tara: 1.7, tarasDetalle: [saca, cesta] }])).toBeNull();
  });

  it('rechaza un desglose que no suma la tara total e indica el número de salida', () => {
    const msg = errorTarasSalidas([
      { pesoBruto: 10, tara: 1 },
      { pesoBruto: 10, tara: 3, tarasDetalle: [saca, cesta] },
    ]);
    expect(msg).toContain('Salida 2');
    expect(msg).toContain('no coinciden');
  });
});

describe('emparejarTarasConFilas', () => {
  const fila = (id: string, extra: Record<string, unknown> = {}) => ({
    id, producto_id: 'p1', lote_destino_id: null, peso_bruto: 10, tara: 1.7, ...extra,
  });

  it('asigna el desglose a la fila con el mismo material, bruto y tara', () => {
    const r = emparejarTarasConFilas(
      [fila('a', { peso_bruto: 99, tara: 0 }), fila('b')],
      [{ productoId: 'p1', pesoBruto: 10, tara: 1.7, tarasDetalle: [saca, cesta] }]
    );
    expect(r).toHaveLength(1);
    expect(r[0].id).toBe('b');
    expect(r[0].tarasDetalle).toEqual([
      { tipo: 'tabla', tara_id: saca.taraId, nombre: 'Saca', cantidad: 2, kg: 1.2 },
      { tipo: 'manual', nombre: 'Manual', kg: 0.5 },
    ]);
  });

  it('no reutiliza una fila para dos salidas idénticas', () => {
    const r = emparejarTarasConFilas(
      [fila('a'), fila('b')],
      [
        { productoId: 'p1', pesoBruto: 10, tara: 1.7, tarasDetalle: [saca, cesta] },
        { productoId: 'p1', pesoBruto: 10, tara: 1.7, tarasDetalle: [cesta, saca] },
      ]
    );
    expect(r.map(x => x.id).sort()).toEqual(['a', 'b']);
  });

  it('ignora salidas sin desglose y salidas sin fila que coincida', () => {
    expect(emparejarTarasConFilas([fila('a')], [{ productoId: 'p1', pesoBruto: 10, tara: 1.7 }])).toEqual([]);
    expect(emparejarTarasConFilas([fila('a')], [{ productoId: 'otro', pesoBruto: 10, tara: 1.7, tarasDetalle: [saca, cesta] }])).toEqual([]);
  });

  it('distingue lote destino y tolera ruido de coma flotante', () => {
    const r = emparejarTarasConFilas(
      [fila('a', { producto_id: null, lote_destino_id: 'l1', tara: 0.30000000000000004 })],
      [{ loteDestinoId: 'l1', pesoBruto: 10, tara: 0.3, tarasDetalle: [{ tipo: 'manual', nombre: 'Manual', kg: 0.3 }] }]
    );
    expect(r.map(x => x.id)).toEqual(['a']);
  });
});

describe('tarasDetalleDeSalidasBd', () => {
  it('lee el jsonb de forma tolerante y omite filas sin desglose', () => {
    const mapa = tarasDetalleDeSalidasBd([
      { id: 'a', taras_detalle: [{ tipo: 'tabla', tara_id: 't', nombre: 'Saca', cantidad: 2, kg: 1.2 }] },
      { id: 'b', taras_detalle: null },
      { id: 'c', taras_detalle: 'basura' },
    ]);
    expect(Array.from(mapa.keys())).toEqual(['a']);
    expect(mapa.get('a')).toEqual([{ tipo: 'tabla', taraId: 't', nombre: 'Saca', cantidad: 2, kg: 1.2 }]);
  });

  it('devuelve un mapa vacío si no hay filas', () => {
    expect(tarasDetalleDeSalidasBd(null).size).toBe(0);
  });
});

describe('contrato de completar con varias taras', () => {
  const base = { pesoBruto: 10, tara: 1.7, fotos: ['u'], tarasDetalle: [saca, cesta] };

  it('los esquemas de ferroso, PCB y mixta aceptan tarasDetalle y siguen aceptando salidas sin él', async () => {
    const m = await import('../src/schemas/transformaciones.js');
    const id = '22222222-2222-4222-8222-222222222222';
    expect(m.completarTransformacionFerrosoSchema.safeParse({ salidas: [{ productoId: id, ...base }] }).success).toBe(true);
    expect(m.completarTransformacionFerrosoSchema.safeParse({ salidas: [{ productoId: id, pesoBruto: 10, tara: 1, fotos: ['u'] }] }).success).toBe(true);
    expect(m.completarTransformacionPCBSchema.safeParse({ salidas: [{ loteDestinoId: id, ...base }] }).success).toBe(true);
    const mixta = m.completarTransformacionMixtaSchema.safeParse({ salidas: [{ tipo: 'material', productoId: id, ...base }] });
    expect(mixta.success).toBe(true);
    if (mixta.success) expect(mixta.data.salidas[0].tarasDetalle).toHaveLength(2);
  });

  it('el desglose y la salida armada para la cola viajan juntos', async () => {
    const { salidasParaCompletar } = await import('../../frontend/src/lib/offline/f4/salidas-f4');
    const fila = { tipo: 'material' as const, productoId: 'p1', loteDestinoId: '', almacenId: '', pesoBruto: 10, tara: 1.7, fotos: [] };
    expect(salidasParaCompletar('ferroso', 'ferroso_no_ferroso', [{ ...fila, tarasDetalle: [saca, cesta] }])[0].tarasDetalle).toHaveLength(2);
    expect(salidasParaCompletar('ferroso', 'ferroso_no_ferroso', [fila])[0]).not.toHaveProperty('tarasDetalle');
  });
});

describe('emparejarTarasConFilas: salidas idénticas y orden estable', () => {
  const fila = (id: string, created_at: string) => ({ id, producto_id: 'p1', lote_destino_id: 'l1', peso_bruto: 10, tara: 1.7, created_at });
  const a = [saca, cesta];
  const b = [cesta, saca];
  const salida = (tarasDetalle?: typeof a) => ({ productoId: 'p1', loteDestinoId: 'l1', pesoBruto: 10, tara: 1.7, tarasDetalle });

  it('asigna el contenido por created_at e id, no por orden del arreglo', () => {
    const r = emparejarTarasConFilas(
      [fila('z', '2026-11-01T00:00:02Z'), fila('y', '2026-11-01T00:00:01Z')],
      [salida(a), salida(b)]
    );
    expect(r[0].id).toBe('y');
    expect(r[0].tarasDetalle[0].nombre).toBe('Saca');
    expect(r[1].id).toBe('z');
    expect(r[1].tarasDetalle[0].nombre).toBe('Manual');
  });

  it('desempata por id con el mismo created_at', () => {
    const t = '2026-11-01T00:00:00Z';
    const r = emparejarTarasConFilas([fila('b', t), fila('a', t)], [salida(a), salida(b)]);
    expect(r.map(x => x.id)).toEqual(['a', 'b']);
    expect(r[1].tarasDetalle[0].nombre).toBe('Manual');
  });

  it('una salida idéntica sin desglose consume su fila y no la roba la siguiente', () => {
    const r = emparejarTarasConFilas([fila('a', '1'), fila('b', '2')], [salida(), salida(a)]);
    expect(r.map(x => x.id)).toEqual(['b']);
  });

  it('exige producto y lote destino a la vez', () => {
    const f = { id: 'a', producto_id: 'p1', lote_destino_id: 'l1', peso_bruto: 10, tara: 1.7 };
    expect(emparejarTarasConFilas([f], [{ ...salida(a), loteDestinoId: 'l2' }])).toEqual([]);
    expect(emparejarTarasConFilas([f], [{ ...salida(a), productoId: 'p2' }])).toEqual([]);
    expect(emparejarTarasConFilas([f], [salida(a)])).toHaveLength(1);
  });
});

describe('tarasDetalleDeSalidasBd: coherencia con la tara', () => {
  const d = [{ tipo: 'manual', nombre: 'M', kg: 1 }];
  it('acepta en el borde 0,005 y descarta en 0,006', () => {
    expect(desgloseTaraCoincide([{ kg: 1 }], 1.005)).toBe(true);
    expect(desgloseTaraCoincide([{ kg: 1 }], 1.006)).toBe(false);
    expect(tarasDetalleDeSalidasBd([{ id: 'a', tara: 1.005, taras_detalle: d }]).has('a')).toBe(true);
    expect(tarasDetalleDeSalidasBd([{ id: 'a', tara: 1.006, taras_detalle: d }]).has('a')).toBe(false);
  });
  it('sin tara en la fila no se puede comprobar y se conserva', () => {
    expect(tarasDetalleDeSalidasBd([{ id: 'a', taras_detalle: d }]).has('a')).toBe(true);
  });
});

describe('taraDetalleSchema: kg', () => {
  const base = { tipo: 'manual' as const, nombre: 'M' };
  it('rechaza infinito, NaN y valores absurdos', () => {
    expect(taraDetalleSchema.safeParse({ ...base, kg: Infinity }).success).toBe(false);
    expect(taraDetalleSchema.safeParse({ ...base, kg: NaN }).success).toBe(false);
    expect(taraDetalleSchema.safeParse({ ...base, kg: 1e9 }).success).toBe(false);
    expect(taraDetalleSchema.safeParse({ ...base, kg: 1.5 }).success).toBe(true);
  });
});

describe('migración: trigger que invalida taras_detalle', () => {
  const sql = readFileSync(new URL('../../docs/migration_transformacion_salida_taras_detalle.sql', import.meta.url), 'utf8');
  const rollback = readFileSync(new URL('../../docs/migration_transformacion_salida_taras_detalle_ROLLBACK.sql', import.meta.url), 'utf8');
  it('es idempotente y solo anula cuando cambia tara y taras_detalle no cambia', () => {
    expect(sql).toMatch(/create or replace function public\.trg_salida_detalle_invalida_taras/i);
    expect(sql).toMatch(/drop trigger if exists trg_salida_detalle_invalida_taras/i);
    expect(sql).toMatch(/before update on public\.transformacion_salida_detalle/i);
    expect(sql).toMatch(/when \(old\.tara is distinct from new\.tara\)/i);
    expect(sql).toMatch(/new\.taras_detalle is not distinct from old\.taras_detalle/i);
  });
  it('ambos archivos son atómicos: begin; al inicio y commit; al final', () => {
    for (const s of [sql, rollback]) {
      expect(s.search(/^begin;$/m)).toBeGreaterThanOrEqual(0);
      expect(s.trimEnd().endsWith('commit;')).toBe(true);
    }
    expect(sql.search(/^begin;$/m)).toBeLessThan(sql.indexOf('alter table'));
  });
  it('el rollback elimina trigger y función antes de la columna', () => {
    const iTrigger = rollback.indexOf('drop trigger if exists trg_salida_detalle_invalida_taras');
    expect(iTrigger).toBeGreaterThanOrEqual(0);
    expect(rollback).toContain('drop function if exists public.trg_salida_detalle_invalida_taras');
    expect(iTrigger).toBeLessThan(rollback.indexOf('drop column'));
  });
});
