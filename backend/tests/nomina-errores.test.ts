import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/utils/logger.js', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { falloNomina, MENSAJE_DESTAJO_NO_HABILITADO, MENSAJE_NOMINA_NO_HABILITADA } from '../src/utils/nomina-errores';

describe('falloNomina', () => {
  it('check_violation sobre un *_tipo_check: 503 con mensaje de migración de destajo pendiente', () => {
    const r = falloNomina(
      { code: '23514', message: 'new row for relation "nomina_trabajadores" violates check constraint "nomina_trabajadores_tipo_check"' },
      'crear', 'No se pudo.',
    );
    expect(r).toEqual({ error: MENSAJE_DESTAJO_NO_HABILITADO, codigo: 503 });
    expect(MENSAJE_DESTAJO_NO_HABILITADO).toMatch(/destajo/);
  });

  it('también para la tabla de nóminas', () => {
    const r = falloNomina({ code: '23514', message: 'violates check constraint "nominas_tipo_check"' }, 'crear', 'x');
    expect(r.codigo).toBe(503);
  });

  it('check_violation de otra restricción: sigue siendo 500 genérico', () => {
    const r = falloNomina({ code: '23514', message: 'violates check constraint "nominas_monto_check"' }, 'crear', 'No se pudo.');
    expect(r).toEqual({ error: 'No se pudo.', codigo: 500 });
  });

  it('mantiene los mapeos existentes', () => {
    expect(falloNomina({ code: '42P01' }, 'x', 'y')).toEqual({ error: MENSAJE_NOMINA_NO_HABILITADA, codigo: 503 });
    expect(falloNomina({ code: '23505' }, 'x', 'y', 'dup')).toEqual({ error: 'dup', codigo: 409 });
    expect(falloNomina({ code: 'P0002' }, 'x', 'y').codigo).toBe(404);
  });
});
