import { describe, it, expect } from 'vitest';
import { diaVigente, msHastaMedianoche } from '../../frontend/src/features/wallet/useHoyNegocio';
import { hoyNegocio } from '../../frontend/src/lib/fecha-negocio';

const MARGEN = 1000;

describe('msHastaMedianoche (medianoche de Caracas, UTC-4)', () => {
  it('a las 20:00 de Caracas faltan 4 horas (más el margen)', () => {
    // 2026-11-11 20:00 Caracas = 2026-11-12 00:00Z
    expect(msHastaMedianoche(new Date('2026-11-12T00:00:00Z'))).toBe(4 * 3600000 + MARGEN);
  });

  it('un segundo antes de la medianoche de Caracas despierta apenas después', () => {
    // 2026-11-11 23:59:59 Caracas = 2026-11-12 03:59:59Z
    expect(msHastaMedianoche(new Date('2026-11-12T03:59:59Z'))).toBe(1000 + MARGEN);
  });

  it('justo a la medianoche de Caracas faltan casi 24 h (ya es el día nuevo)', () => {
    expect(msHastaMedianoche(new Date('2026-11-12T04:00:00Z'))).toBe(24 * 3600000 + MARGEN);
  });

  it('al despertar el día de negocio ya es el siguiente (incluye fin de mes y de año)', () => {
    for (const inicio of ['2026-11-12T01:00:00Z', '2026-12-31T20:00:00Z', '2027-03-01T10:00:00Z', '2024-02-29T15:00:00Z']) {
      const ahora = new Date(inicio);
      const despues = new Date(ahora.getTime() + msHastaMedianoche(ahora));
      expect(hoyNegocio(despues)).not.toBe(hoyNegocio(ahora));
    }
  });

  it('es siempre positivo y no pasa de un día más el margen', () => {
    for (let h = 0; h < 48; h += 1) {
      const ms = msHastaMedianoche(new Date(Date.UTC(2026, 10, 11, h)));
      expect(ms).toBeGreaterThan(0);
      expect(ms).toBeLessThanOrEqual(24 * 3600000 + MARGEN);
    }
  });
});

describe('diaVigente (cambio de día)', () => {
  it('si el día no cambió devuelve el mismo texto', () => {
    expect(diaVigente('2026-11-11', new Date('2026-11-11T15:00:00Z'))).toBe('2026-11-11');
  });

  it('pasada la medianoche de Caracas cambia al día nuevo', () => {
    expect(diaVigente('2026-11-11', new Date('2026-11-12T04:00:01Z'))).toBe('2026-11-12');
  });

  it('entre las 00:00Z y las 04:00Z de Caracas todavía es el día anterior', () => {
    expect(diaVigente('2026-11-11', new Date('2026-11-12T02:00:00Z'))).toBe('2026-11-11');
  });
});
