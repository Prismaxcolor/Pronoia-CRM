import { describe, it, expect } from 'vitest';
import { CATALOGO_EVENTOS, buscarEvento, type ContextoEvento } from '../src/services/grupo-eventos.js';
import { escaparHtml } from '../src/utils/grupo-formato.js';
import { esRespuestaRepetida } from '../src/middlewares/notificar-grupo.js';

const ctx = (reqBody: Record<string, unknown>, resBody: Record<string, unknown>): ContextoEvento =>
  ({ metodo: 'POST', ruta: '', params: {}, reqBody, resBody, extra: {} });

describe('avisos de las acciones masivas', () => {
  it('una respuesta repetida (doble envío) no genera un segundo aviso', () => {
    expect(esRespuestaRepetida({ aplicados: 2, repetida: true })).toBe(true);
    expect(esRespuestaRepetida({ aplicados: 2 })).toBe(false);
    expect(esRespuestaRepetida(null)).toBe(false);
    expect(esRespuestaRepetida('x')).toBe(false);
  });

  it('anular en masa es crítico, solo muestra conteo y motivo (nunca montos ni ids) y el motivo sale escapado', () => {
    const evento = buscarEvento('POST', '/api/cochinito/masivo/movimientos/anular')?.evento;
    expect(evento?.importancia).toBe('critica');
    const lineas = evento!.detalles!(ctx(
      { motivo: '<b>Error</b> & más', ids: ['x'], monto: 500 },
      { aplicados: 3, solicitados: 4, resultados: [{ id: 'x', motivo: 'Saldo 500' }] },
    ));
    expect(lineas).toEqual(['Registros: 3 de 4', 'Motivo: <b>Error</b> & más']);
    expect(lineas.join(' ')).not.toMatch(/500|\bx\b/);
    expect(escaparHtml(lineas[1])).toBe('Motivo: &lt;b&gt;Error&lt;/b&gt; &amp; más');
  });

  it('categoría y nota en masa son normales y solo muestran el conteo', () => {
    for (const ruta of ['categoria', 'nota']) {
      const evento = CATALOGO_EVENTOS.find(e => e.ruta === `/api/cochinito/masivo/movimientos/${ruta}`);
      expect(evento?.importancia).toBe('normal');
      expect(evento!.detalles!(ctx({ nota: 'secreto' }, { aplicados: 1, solicitados: 2 }))).toEqual(['Registros: 1 de 2']);
    }
  });
});
