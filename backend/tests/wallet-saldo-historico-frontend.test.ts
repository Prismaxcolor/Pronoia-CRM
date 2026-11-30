import { describe, it, expect } from 'vitest';
import { consultaSaldoHistorico, saldoCuentaEn, saldoTotalUsdEn } from '../../frontend/src/services/saldo-historico-service.js';
import type { SaldoHistorico } from '../../shared/types/saldo-historico.js';

const datos: SaldoHistorico = {
  ocultaMovimientos: false, tasasNoDisponibles: false,
  desde: '2026-11-09', hasta: '2026-11-10', dias: ['2026-11-09', '2026-11-10'],
  cuentas: [{
    bancaId: 'a', nombre: 'A', moneda: 'USD', archivada: false, saldoActual: 5, diferenciaConSaldoActual: 0,
    serie: [{ fecha: '2026-11-09', saldo: 4, saldoUsd: 4 }, { fecha: '2026-11-10', saldo: 5, saldoUsd: 5 }],
    variacion: { fechaBase: '2026-11-08', base: 0, actual: 5, porcentaje: null }, variacionUsd: null,
  }],
  total: { serie: [{ fecha: '2026-11-09', saldoUsd: 4 }, { fecha: '2026-11-10', saldoUsd: 5 }], variacion: { fechaBase: '2026-11-08', base: 0, actual: 5, porcentaje: null } },
};

describe('cliente del saldo histórico', () => {
  it('arma la consulta con rango, cuentas y archivadas', () => {
    expect(consultaSaldoHistorico({ desde: '2026-10-01', hasta: '2026-10-31' })).toBe('desde=2026-10-01&hasta=2026-10-31');
    expect(consultaSaldoHistorico({ desde: 'd', hasta: 'h', bancas: ['x', 'y'], incluirArchivadas: true })).toBe('desde=d&hasta=h&bancas=x%2Cy&incluirArchivadas=true');
    expect(consultaSaldoHistorico({ desde: 'd', hasta: 'h', bancas: [] })).toBe('desde=d&hasta=h');
    expect(consultaSaldoHistorico({ puntos: ['2026-11-10', '2026-11-20'] })).toBe('puntos=2026-11-10%2C2026-11-20');
  });
  it('busca el saldo total y por cuenta de un día (cabeceras de grupo de Registros)', () => {
    expect(saldoTotalUsdEn(datos, '2026-11-10')).toBe(5);
    expect(saldoTotalUsdEn(datos, '2026-12-01')).toBeNull();
    expect(saldoCuentaEn(datos, 'a', '2026-11-09')).toBe(4);
    expect(saldoCuentaEn(datos, 'zz', '2026-11-09')).toBeNull();
  });
});
