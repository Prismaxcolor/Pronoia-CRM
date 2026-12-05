import { describe, it, expect } from 'vitest';
import {
  MAX_MASIVO_CATEGORIA, MAX_MASIVO_POR_ITEM, armarRespuesta, aplicadoItem, mensajeSinAplicados, rechazadoItem,
  rechazoParaCategoria, type FilaMasiva,
} from '../src/utils/movimientos-masivo.js';
import { accesoDeFilas, ACCESO_TOTAL } from '../src/utils/banca-acceso.js';
import * as compartido from '../../shared/types/movimientos-masivo.js';

const fila = (extra: Partial<FilaMasiva> = {}): FilaMasiva => ({
  id: 'm1', tipo: 'egreso', anulado: false, subtipo: null, grupo_id: null, banca_origen_id: 'b1', banca_destino_id: null,
  proveedor_id: null, categoria_id: null, comision_de_id: null, mesa_comision_de_id: null, ...extra,
});
const ctx = (acceso = ACCESO_TOTAL, ocultos: string[] = []) => ({ acceso, ocultos: new Set(ocultos) });

describe('topes del lote', () => {
  it('el backend y shared usan los mismos topes', () => {
    expect(MAX_MASIVO_POR_ITEM).toBe(compartido.MAX_MASIVO_POR_ITEM);
    expect(MAX_MASIVO_CATEGORIA).toBe(compartido.MAX_MASIVO_CATEGORIA);
  });
});

describe('armarRespuesta', () => {
  it('cuenta aplicados y rechazados sin mutar la lista', () => {
    const resultados = [aplicadoItem('a'), rechazadoItem('b', 'No', 409), aplicadoItem('c', 'ojo')];
    const r = armarRespuesta('anular', resultados);
    expect(r).toMatchObject({ operacion: 'anular', solicitados: 3, aplicados: 2, rechazados: 1 });
    expect(r.resultados).toEqual(resultados);
    expect(r.resultados).not.toBe(resultados);
    expect(r.resultados[2].advertencia).toBe('ojo');
  });

  it('avisa cuántos movimientos quedaron sin registrarse en el historial', () => {
    const r = armarRespuesta('categoria', [aplicadoItem('a', 'sin historial'), aplicadoItem('b')]);
    expect(r.advertencia).toMatch(/1 de 2/);
  });

  it('sin advertencias no agrega el campo', () => {
    expect('advertencia' in armarRespuesta('nota', [aplicadoItem('a')])).toBe(false);
  });
});

describe('mensajeSinAplicados', () => {
  it('resume los motivos distintos con su cantidad', () => {
    const msg = mensajeSinAplicados('anular', [rechazadoItem('a', 'Ya anulado', 409), rechazadoItem('b', 'Ya anulado', 409), rechazadoItem('c', 'Sin acceso', 403)]);
    expect(msg).toContain('No se anuló ningún registro');
    expect(msg).toContain('Ya anulado (2)');
    expect(msg).toContain('Sin acceso (1)');
  });

  it('muestra como máximo 3 motivos', () => {
    const resultados = ['a', 'b', 'c', 'd'].map(m => rechazadoItem(m, `Motivo ${m}`, 409));
    expect(mensajeSinAplicados('nota', resultados).match(/Motivo [a-d]/g)).toHaveLength(3);
  });
});

describe('rechazoParaCategoria', () => {
  it('un egreso manual vigente de una cuenta permitida se acepta', () => {
    expect(rechazoParaCategoria(fila(), ctx())).toBeNull();
  });

  it('un movimiento que no existe es 404', () => {
    expect(rechazoParaCategoria(undefined, ctx())).toMatchObject({ codigo: 404 });
  });

  it('anulado, transferencia, pago/cobro y comisiones se rechazan con 409', () => {
    for (const extra of [
      { anulado: true }, { tipo: 'transferencia' as const }, { subtipo: 'pago' }, { grupo_id: 'g' },
      { comision_de_id: 'x' }, { mesa_comision_de_id: 'x' },
    ]) {
      expect(rechazoParaCategoria(fila(extra), ctx()), JSON.stringify(extra)).toMatchObject({ codigo: 409 });
    }
  });

  it('una cuenta sin acceso responde 403 y una de solo consulta también', () => {
    const sinAcceso = accesoDeFilas([{ banca_id: 'otra', puede_editar: true }]);
    expect(rechazoParaCategoria(fila(), ctx(sinAcceso))).toMatchObject({ codigo: 403 });
    const soloConsulta = accesoDeFilas([{ banca_id: 'b1', puede_editar: false }]);
    expect(rechazoParaCategoria(fila(), ctx(soloConsulta))).toMatchObject({ codigo: 403 });
    const editable = accesoDeFilas([{ banca_id: 'b1', puede_editar: true }]);
    expect(rechazoParaCategoria(fila(), ctx(editable))).toBeNull();
  });

  it('un movimiento de un proveedor oculto se ve como inexistente para quien no lo puede ver', () => {
    expect(rechazoParaCategoria(fila({ proveedor_id: 'p1' }), ctx(ACCESO_TOTAL, ['p1']))).toMatchObject({ codigo: 404 });
    expect(rechazoParaCategoria(fila({ proveedor_id: 'p2' }), ctx(ACCESO_TOTAL, ['p1']))).toBeNull();
  });
});
