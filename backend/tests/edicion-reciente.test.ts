import { describe, expect, it } from 'vitest';
import { finDeEdicionReciente } from '../src/utils/edicion-reciente.js';
import { finDeEdicionReciente as finEnFrontend } from '../../shared/edicion-reciente.js';

describe('edición de un registro reciente', () => {
  const creadoEn = '2026-11-30T12:00:00Z';
  const inicio = Date.parse(creadoEn);

  it('autoriza al autor hasta justo antes de cumplir cinco minutos', () => {
    expect(finDeEdicionReciente('autor', creadoEn, 'autor', inicio)).toBe(inicio + 300_000);
    expect(finDeEdicionReciente('autor', creadoEn, 'autor', inicio + 299_999)).toBe(inicio + 300_000);
    expect(finDeEdicionReciente('autor', creadoEn, 'autor', inicio + 300_000)).toBeNull();
  });

  it('exige llave para otro usuario, tiempos futuros y registros sin fecha fiable', () => {
    expect(finDeEdicionReciente('autor', creadoEn, 'otro', inicio)).toBeNull();
    expect(finDeEdicionReciente('autor', creadoEn, 'autor', inicio - 1)).toBeNull();
    expect(finDeEdicionReciente('autor', null, 'autor', inicio)).toBeNull();
    expect(finDeEdicionReciente('autor', 'inválida', 'autor', inicio)).toBeNull();
  });

  it('calcula la misma ventana en la API y en el navegador', () => {
    for (const ahora of [inicio - 1, inicio, inicio + 299_999, inicio + 300_000]) {
      expect(finEnFrontend('autor', creadoEn, 'autor', ahora)).toBe(finDeEdicionReciente('autor', creadoEn, 'autor', ahora));
    }
  });
});
