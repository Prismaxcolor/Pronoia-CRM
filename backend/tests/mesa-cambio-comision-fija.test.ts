import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { planificarCobroMesa } from '../src/utils/mesa-cambio-cobro.js';
import { comisionEnUsd, construirEstadoCuenta, type AsientoMesa } from '../src/utils/mesa-cambio.js';

/**
 * Comisión FIJA del cambista: no se prorratea en los cobros parciales. Ejemplo base: transferencia de USD 1.000
 * con comisión de USD 20 (2%): el cambista debe entregar 980; la comisión (20) queda asentada de una vez como
 * gasto a su favor y los cobros saldan solo el neto.
 */
const base = { neto: 980, cobrado: 0, cargoUsd: 1000, usdYaCobrado: 0, comisionUsd: 20, comisionAsentadaUsd: 0 };

describe('planificarCobroMesa con comisión fija', () => {
  it('cobro parcial de 40% del neto: COBRO por 40% del neto y comisión completa asentada', () => {
    const p = planificarCobroMesa({ ...base, monto: 392 });
    expect(p).toEqual({ ok: true, cobro: 392, pendiente: 588, completa: false, usdCobro: 392, comisionAsientoUsd: 20 });
  });

  it('el segundo cobro no vuelve a asentar la comisión y el último cierra exacto', () => {
    const segundo = planificarCobroMesa({ ...base, cobrado: 392, usdYaCobrado: 392, comisionAsentadaUsd: 20, monto: 98 });
    expect(segundo).toMatchObject({ ok: true, usdCobro: 98, comisionAsientoUsd: 0, completa: false });
    const ultimo = planificarCobroMesa({ ...base, cobrado: 490, usdYaCobrado: 490, comisionAsentadaUsd: 20, monto: null });
    expect(ultimo).toMatchObject({ ok: true, completa: true, usdCobro: 490, comisionAsientoUsd: 0 });
  });

  it('cobro total directo: COBRO por el neto y COMISION por la comisión (suman el CARGO)', () => {
    const p = planificarCobroMesa({ ...base, monto: null });
    expect(p).toMatchObject({ ok: true, completa: true, usdCobro: 980, comisionAsientoUsd: 20 });
  });

  it('transferencia histórica con cobros previos y sin asiento COMISION conserva el modelo anterior', () => {
    const p = planificarCobroMesa({ ...base, cobrado: 490, usdYaCobrado: 500, monto: null });
    expect(p).toMatchObject({ ok: true, completa: true, usdCobro: 500, comisionAsientoUsd: 0 });
  });

  it('sin comisión se comporta como siempre', () => {
    const p = planificarCobroMesa({ neto: 1000, cobrado: 0, cargoUsd: 1000, usdYaCobrado: 0, comisionUsd: 0, comisionAsentadaUsd: 0, monto: 250 });
    expect(p).toMatchObject({ ok: true, usdCobro: 250, comisionAsientoUsd: 0 });
  });

  it('los parámetros de comisión son opcionales (compatibilidad)', () => {
    const p = planificarCobroMesa({ neto: 980, cobrado: 0, cargoUsd: 1000, usdYaCobrado: 0, monto: 490 });
    expect(p).toMatchObject({ ok: true, usdCobro: 500, comisionAsientoUsd: 0 });
  });

  it('la suma de COBRO + COMISION de cualquier secuencia de cobros iguala al CARGO', () => {
    let cobrado = 0, usd = 0, comAsentada = 0;
    for (const monto of [100.1, 333.33, 0.01, null] as const) {
      const p = planificarCobroMesa({ neto: 980, cobrado, cargoUsd: 1003.37, usdYaCobrado: usd, comisionUsd: 20.48, comisionAsentadaUsd: comAsentada, monto });
      if (!p.ok) throw new Error(p.error);
      cobrado = Math.round((cobrado + p.cobro) * 100) / 100;
      usd = Math.round((usd + p.usdCobro) * 100) / 100;
      comAsentada = Math.round((comAsentada + p.comisionAsientoUsd) * 100) / 100;
    }
    expect(Math.round((usd + comAsentada) * 100) / 100).toBe(1003.37);
  });
});

describe('estado de cuenta tras un cobro parcial con comisión fija', () => {
  const fila = (o: Partial<AsientoMesa> & Pick<AsientoMesa, 'id' | 'numero' | 'tipo' | 'montoUsd'>): AsientoMesa =>
    ({ fecha: '2026-11-20', anulado: false, movimientoId: 'm1', ...o });

  it('saldo = CARGO - COMISION - COBRO; la comisión es un gasto a favor del cambista con su referencia', () => {
    const p = planificarCobroMesa({ ...base, monto: 392 });
    if (!p.ok) throw new Error(p.error);
    const e = construirEstadoCuenta([
      fila({ id: 'a1', numero: 1, tipo: 'CARGO', montoUsd: 1000 }),
      fila({ id: 'a2', numero: 2, tipo: 'COBRO', montoUsd: p.usdCobro, referencia: 'REF-1' }),
      fila({ id: 'a3', numero: 3, tipo: 'COMISION', montoUsd: p.comisionAsientoUsd, referencia: 'REF-1' }),
    ], {});
    expect(e.saldoFinal).toBe(588);
    const com = e.filas.find(f => f.tipo === 'COMISION');
    expect(com).toMatchObject({ cobro: 20, referencia: 'REF-1', movimientoId: 'm1' });
  });

  it('la comisión en USD del estado de cuenta coincide con la que asienta el cobro', () => {
    expect(comisionEnUsd(1000, 20, 1000)).toBe(20);
  });
});

describe('planificarCobroMesa: sin recortes silenciosos (espejo de las excepciones del SQL)', () => {
  const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
  const sinCom = { comisionUsd: 0, comisionAsentadaUsd: 0 };

  it('(a) cobro parcial minúsculo que redondea a 0 USD se rechaza', () => {
    const p = planificarCobroMesa({ neto: 40000, cobrado: 0, cargoUsd: 1000, usdYaCobrado: 0, ...sinCom, monto: 0.01 });
    expect(p).toMatchObject({ ok: false, error: expect.stringContaining('demasiado pequeño') });
  });

  it('(b) parciales que cobran de más por redondeo: el cobro que completa queda negativo y se rechaza', () => {
    let cobrado = 0, usd = 0;
    for (let i = 0; i < 4; i++) {
      const p = planificarCobroMesa({ neto: 5, cobrado, cargoUsd: 0.03, usdYaCobrado: usd, ...sinCom, monto: 1 });
      if (!p.ok) throw new Error(p.error);
      expect(p.usdCobro).toBe(0.01);
      cobrado = r2(cobrado + p.cobro);
      usd = r2(usd + p.usdCobro);
    }
    const ultimo = planificarCobroMesa({ neto: 5, cobrado, cargoUsd: 0.03, usdYaCobrado: usd, ...sinCom, monto: null });
    expect(ultimo).toMatchObject({ ok: false, error: expect.stringContaining('Descuadre') });
  });

  it('redondeo con 3 parciales de 1/3: el último toma el resto y la suma iguala al CARGO', () => {
    let cobrado = 0, usd = 0;
    const usdCobros: number[] = [];
    for (const monto of [1, 1, null] as const) {
      const p = planificarCobroMesa({ neto: 3, cobrado, cargoUsd: 10, usdYaCobrado: usd, ...sinCom, monto });
      if (!p.ok) throw new Error(p.error);
      usdCobros.push(p.usdCobro);
      cobrado = r2(cobrado + p.cobro);
      usd = r2(usd + p.usdCobro);
    }
    expect(usdCobros).toEqual([3.33, 3.33, 3.34]);
    expect(usd).toBe(10);
  });

  it('cierre exacto en 0: el cobro que completa es válido con usdCobro = 0 (el SQL no inserta asiento de 0)', () => {
    const p = planificarCobroMesa({ neto: 3, cobrado: 2, cargoUsd: 0.02, usdYaCobrado: 0.02, ...sinCom, monto: null });
    expect(p).toEqual({ ok: true, cobro: 1, pendiente: 0, completa: true, usdCobro: 0, comisionAsientoUsd: 0 });
  });

  it('primer cobro = cobrado 0: un cobro histórico con USD 0 no provoca comisión en el siguiente', () => {
    const p = planificarCobroMesa({ ...base, cobrado: 490, usdYaCobrado: 0, monto: 98 });
    expect(p).toMatchObject({ ok: true, comisionAsientoUsd: 0 });
  });
});

describe('migration_mesa_cambio_comision_fija.sql', () => {
  const dir = path.resolve(__dirname, '../../docs');
  const sql = readFileSync(path.join(dir, 'migration_mesa_cambio_comision_fija.sql'), 'utf8');
  const rollback = readFileSync(path.join(dir, 'migration_mesa_cambio_comision_fija_ROLLBACK.sql'), 'utf8');

  it('exige la migración del asiento COMISION y redefine la RPC de cobro', () => {
    expect(sql).toMatch(/Falta migration_mesa_cambio_comision_asiento\.sql/);
    expect(sql).toMatch(/create or replace function public\.cobrar_transferencia_mesa_cambio/);
  });

  it('asienta la comisión en el primer cobro (cobrado = 0) y no toca el histórico', () => {
    expect(sql).toMatch(/when v_cobrado = 0 then v_com_as_usd/);
    expect(sql).toMatch(/v_com_ya = 0 and v_cobrado = 0 and v_com_as_usd > 0/);
    expect(sql).toMatch(/v_neto_usd/);
    expect(sql).toMatch(/'COMISION'/);
  });

  it('rechaza (excepción) el parcial que redondea a 0 y el descuadre negativo; ya no recorta a 0', () => {
    expect(sql).toMatch(/if not v_completa and v_usd <= 0 then\s+raise exception/);
    expect(sql).toMatch(/if v_completa and v_usd < 0 then\s+raise exception/);
    expect(sql).not.toMatch(/if v_usd < 0 then v_usd := 0/);
  });

  it('verifica precondiciones: columna, trigger guardián y función base', () => {
    expect(sql).toMatch(/column_name = 'mesa_comision_de_id'/);
    expect(sql).toMatch(/tgname = 'trg_movimientos_mesa_comision_proteger'/);
    expect(sql).toMatch(/to_regprocedure\('public\.cobrar_transferencia_mesa_cambio/);
  });

  it('incluye la consulta de verificación y la secuencia manual de prueba', () => {
    expect(sql).toMatch(/as cuadre/);
    expect(sql).toMatch(/Cobro parcial 392/);
  });

  it('el rollback es atómico: guard + restauración de la RPC anterior sin borrar asientos', () => {
    expect(rollback).toMatch(/^begin;/m);
    expect(rollback).toMatch(/^commit;/m);
    expect(rollback).toMatch(/Hay transferencias en cobro parcial con comisión ya asentada/);
    expect(rollback).toMatch(/create or replace function public\.cobrar_transferencia_mesa_cambio/);
    expect(rollback).toMatch(/set search_path = public, pg_temp/);
    expect(rollback).toMatch(/grant execute on function public\.cobrar_transferencia_mesa_cambio\(uuid, numeric, numeric, uuid\) to service_role/);
    expect(rollback).not.toMatch(/delete from public\.cambista_asientos/i);
  });
});
