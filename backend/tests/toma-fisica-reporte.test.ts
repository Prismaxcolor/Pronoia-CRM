import { describe, it, expect, vi } from 'vitest';
import {
  armarMensajesReporte,
  enviarMensajesEnOrden,
  LIMITE_MENSAJE_REPORTE,
  MAX_MENSAJES_REPORTE,
  PAUSA_ENTRE_MENSAJES_MS,
  DEADLINE_ENVIO_MS,
  type TomaReporte,
} from '../src/utils/toma-fisica-reporte.js';

const ZONA = 'America/Caracas';

function toma(parcial: Partial<TomaReporte> = {}): TomaReporte {
  return {
    codigo: 'INV-0007',
    estado: 'abierta',
    almacenNombre: 'Almacén Principal',
    alcance: 'categoria',
    categoriaNombres: ['Ferroso'],
    descripcion: null,
    abiertaPorNombre: 'Julio',
    abiertaEn: '2026-11-20T14:00:00Z',
    lineas: [],
    ...parcial,
  };
}

const linea = (parcial: Record<string, unknown> = {}) => ({
  productoNombre: 'Chatarra A',
  loteNombre: null,
  stockTeorico: 120.5,
  stockReal: 0,
  diferencia: -120.5,
  cantidadPesajes: 0,
  ...parcial,
});

describe('armarMensajesReporte', () => {
  it('lista productos con esperado y marca pendientes y contados', () => {
    const [msg] = armarMensajesReporte(
      [toma({ lineas: [linea(), linea({ productoNombre: 'Chatarra B', stockTeorico: 90, stockReal: 88, diferencia: -2, cantidadPesajes: 2 })] })],
      ZONA,
    );
    expect(msg).toContain('INV-0007');
    expect(msg).toContain('Almacén Principal');
    expect(msg).toContain('Productos a inventariar (2)');
    expect(msg).toContain('⬜ Chatarra A');
    expect(msg).toContain('120,5 kg');
    expect(msg).toContain('✅ Chatarra B');
    expect(msg).toContain('contado 88 kg');
    expect(msg).toContain('Contados: 1 de 2');
  });

  it('en alcance por lote rotula lotes completos', () => {
    const [msg] = armarMensajesReporte(
      [toma({ alcance: 'lote', categoriaNombres: ['PCB'], lineas: [linea({ productoNombre: null, loteNombre: 'Lote 1' })] })],
      ZONA,
    );
    expect(msg).toContain('Lotes a inventariar (1)');
    expect(msg).toContain('Lote 1');
    expect(msg).toContain('PCB');
  });

  it('escapa HTML en nombres y descripción', () => {
    const [msg] = armarMensajesReporte(
      [toma({ descripcion: 'a <b>&</b>', lineas: [linea({ productoNombre: 'X <script>' })] })],
      ZONA,
    );
    expect(msg).not.toContain('<script>');
    expect(msg).toContain('X &lt;script&gt;');
    expect(msg).toContain('a &lt;b&gt;&amp;&lt;/b&gt;');
  });

  it('avisa cuando la toma no tiene nada en su alcance', () => {
    const [msg] = armarMensajesReporte([toma()], ZONA);
    expect(msg).toContain('Sin productos ni lotes en el alcance');
  });

  it('divide en varios mensajes ordenados sin pasar el límite de Telegram', () => {
    const lineas = Array.from({ length: 200 }, (_, i) => linea({ productoNombre: `Producto número ${i + 1}`, stockTeorico: i * 10 }));
    const mensajes = armarMensajesReporte([toma({ lineas })], ZONA);
    expect(mensajes.length).toBeGreaterThan(1);
    for (const m of mensajes) expect(m.length).toBeLessThanOrEqual(LIMITE_MENSAJE_REPORTE);
    expect(mensajes[0]).toContain(`(1/${mensajes.length})`);
    expect(mensajes.at(-1)).toContain(`(${mensajes.length}/${mensajes.length})`);
    // ninguna línea se pierde ni se repite
    const todo = mensajes.join('\n');
    for (let i = 1; i <= 200; i++) expect(todo.match(new RegExp(`Producto número ${i} —`, 'g'))).toHaveLength(1);
    // las continuaciones indican a qué toma pertenecen
    expect(mensajes[1]).toContain('INV-0007');
  });

  it('con varias tomas antepone un resumen y mantiene cada toma completa', () => {
    const mensajes = armarMensajesReporte(
      [toma(), toma({ codigo: 'INV-0008', almacenNombre: 'Patio' })],
      ZONA,
    );
    expect(mensajes[0]).toContain('2 tomas físicas');
    expect(mensajes[0]).toContain('INV-0007');
    expect(mensajes[0]).toContain('INV-0008');
    expect(mensajes.join('\n')).toContain('Patio');
  });

  it('un solo mensaje no lleva sufijo de partes', () => {
    const [msg] = armarMensajesReporte([toma({ lineas: [linea()] })], ZONA);
    expect(msg).not.toMatch(/\(\d+\/\d+\)/);
  });

  it('sin tomas devuelve un único aviso explicativo', () => {
    const mensajes = armarMensajesReporte([], ZONA);
    expect(mensajes).toHaveLength(1);
    expect(mensajes[0]).toContain('No hay tomas físicas abiertas');
  });
});

describe('límites por construcción', () => {
  const TELEGRAM = 4096;
  const largo = 'N'.repeat(300);

  it('con 100 categorías de nombres largos ningún mensaje supera el límite', () => {
    const categorias = Array.from({ length: 100 }, (_, i) => `${largo}${i}`);
    const mensajes = armarMensajesReporte([toma({ categoriaNombres: categorias, lineas: [linea()] })], ZONA);
    for (const m of mensajes) expect(m.length).toBeLessThanOrEqual(TELEGRAM);
    expect(mensajes[0]).toContain('…');
  });

  it('recorta código, almacén, descripción y responsable aunque estén llenos de caracteres que se escapan', () => {
    const t = toma({ codigo: '&'.repeat(500), almacenNombre: '<'.repeat(500), descripcion: '>'.repeat(500), abiertaPorNombre: '&'.repeat(500), lineas: [linea()] });
    for (const m of armarMensajesReporte([t], ZONA)) expect(m.length).toBeLessThanOrEqual(TELEGRAM);
  });

  it('el resumen de muchas tomas también se reparte sin pasar el límite', () => {
    const tomas = Array.from({ length: 80 }, (_, i) => toma({ codigo: `INV-${i}-${largo}`, almacenNombre: largo }));
    for (const m of armarMensajesReporte(tomas, ZONA)) expect(m.length).toBeLessThanOrEqual(TELEGRAM);
  });

  it('no escapa dos veces: & queda como &amp; y nunca como &amp;amp;', () => {
    const [m] = armarMensajesReporte([toma({ almacenNombre: 'Chatarra & Cía', lineas: [linea({ productoNombre: 'A & B' })] })], ZONA);
    expect(m).toContain('Chatarra &amp; Cía');
    expect(m).toContain('A &amp; B');
    expect(m).not.toContain('&amp;amp;');
  });

  it('un reporte enorme se corta en MAX_MENSAJES_REPORTE con un aviso de truncado dentro del tope', () => {
    const lineas = Array.from({ length: 1500 }, (_, i) => linea({ productoNombre: `Producto ${i} ${'x'.repeat(40)}` }));
    const mensajes = armarMensajesReporte([toma({ lineas })], ZONA);
    expect(mensajes).toHaveLength(MAX_MENSAJES_REPORTE);
    const aviso = mensajes[mensajes.length - 1];
    expect(aviso).toMatch(/Reporte truncado:<\/b> faltan \d+ líneas; revisa el resto en el sistema/);
    const enviadas = mensajes.slice(0, -1).flatMap(m => m.split('\n')).filter(l => l.startsWith('⬜')).length;
    const faltan = Number(/faltan (\d+) líneas/.exec(aviso)?.[1]);
    expect(enviadas + faltan).toBe(1500);
    expect(aviso).toContain(`(${MAX_MENSAJES_REPORTE}/${MAX_MENSAJES_REPORTE})`);
  });

  it('un reporte corto no se trunca', () => {
    expect(armarMensajesReporte([toma({ lineas: [linea()] })], ZONA)).toHaveLength(1);
  });
});

describe('enviarMensajesEnOrden', () => {
  const sinEspera = { dormir: vi.fn().mockResolvedValue(undefined) };

  it('envía en orden y cuenta los enviados', async () => {
    const enviar = vi.fn().mockResolvedValue(true);
    const r = await enviarMensajesEnOrden(['a', 'b', 'c'], enviar, sinEspera);
    expect(enviar.mock.calls.map(c => c[0])).toEqual(['a', 'b', 'c']);
    expect(r).toEqual({ enviados: 3, total: 3, ok: true });
  });

  it('se detiene en el primer fallo para no mandar partes sueltas', async () => {
    const enviar = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const r = await enviarMensajesEnOrden(['a', 'b', 'c'], enviar, sinEspera);
    expect(enviar).toHaveBeenCalledTimes(2);
    expect(r).toEqual({ enviados: 1, total: 3, ok: false, corte: 'fallo' });
  });

  it('fallo parcial con enviados > 0 informa cuántos salieron', async () => {
    const enviar = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const r = await enviarMensajesEnOrden(['a', 'b', 'c', 'd'], enviar, sinEspera);
    expect(r).toMatchObject({ enviados: 2, total: 4, ok: false });
  });

  it('un envío que lanza se cuenta como fallo y no propaga el error', async () => {
    const enviar = vi.fn().mockRejectedValue(new Error('red'));
    const r = await enviarMensajesEnOrden(['a'], enviar, sinEspera);
    expect(r).toEqual({ enviados: 0, total: 1, ok: false, corte: 'fallo' });
  });

  it('pausa entre mensajes (no antes del primero ni después del último)', async () => {
    const dormir = vi.fn().mockResolvedValue(undefined);
    await enviarMensajesEnOrden(['a', 'b', 'c'], vi.fn().mockResolvedValue(true), { dormir });
    expect(dormir).toHaveBeenCalledTimes(2);
    expect(dormir).toHaveBeenCalledWith(PAUSA_ENTRE_MENSAJES_MS);
  });

  it('se detiene al agotarse el tiempo total y reporta lo enviado', async () => {
    let reloj = 0;
    const enviar = vi.fn(async () => { reloj += 20_000; return true; });
    const r = await enviarMensajesEnOrden(['a', 'b', 'c', 'd'], enviar, { dormir: async () => undefined, ahora: () => reloj });
    expect(DEADLINE_ENVIO_MS).toBe(45_000);
    expect(r).toEqual({ enviados: 3, total: 4, ok: false, corte: 'tiempo' });
  });
});
