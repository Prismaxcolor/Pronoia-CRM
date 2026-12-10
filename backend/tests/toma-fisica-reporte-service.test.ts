import { describe, it, expect, vi, beforeEach } from 'vitest';

const env = vi.hoisted(() => ({
  ENV: { GRUPO_NOTIFICACIONES_ACTIVAS: true, N8N_WEBHOOK_GRUPO: 'https://n8n.test/hook', GRUPO_ZONA_HORARIA: 'America/Caracas' },
}));
vi.mock('../src/config/env.js', () => env);

const enviarAvisoN8n = vi.hoisted(() => vi.fn());
vi.mock('../src/services/n8n-aviso.js', () => ({ enviarAvisoN8n }));

const servicio = vi.hoisted(() => ({
  listarTomasFisicas: vi.fn(),
  obtenerTomaFisica: vi.fn(),
  resumenTomaFisica: vi.fn(),
}));
vi.mock('../src/services/toma-fisica-service.js', () => servicio);

const logger = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock('../src/utils/logger.js', () => ({ logger }));

import { enviarReporteTomasFisicas } from '../src/services/toma-fisica-reporte-service.js';

const toma = (id: string, estado = 'abierta') => ({
  id, codigo: `INV-${id}`, estado, almacenNombre: 'Principal', alcance: 'lote', categoriaNombres: ['PCB'],
  descripcion: null, abiertaPorNombre: 'Julio', abiertaEn: '2026-11-20T14:00:00Z',
});
const lineas = [{ productoNombre: null, loteNombre: 'Lote 1', stockTeorico: 50, stockReal: 0, diferencia: 0, cantidadPesajes: 0 }];

beforeEach(() => {
  vi.clearAllMocks();
  env.ENV.GRUPO_NOTIFICACIONES_ACTIVAS = true;
  env.ENV.N8N_WEBHOOK_GRUPO = 'https://n8n.test/hook';
  enviarAvisoN8n.mockResolvedValue({ ok: true });
  servicio.resumenTomaFisica.mockResolvedValue(lineas);
});

describe('enviarReporteTomasFisicas', () => {
  it('envía el reporte de una toma al grupo en HTML, sin encolar', async () => {
    servicio.obtenerTomaFisica.mockResolvedValue(toma('0001'));
    const r = await enviarReporteTomasFisicas({ tipo: 'toma', tomaId: 'x' });
    expect(r).toMatchObject({ ok: true, enviados: 1, total: 1, tomas: 1 });
    const envio = enviarAvisoN8n.mock.calls[0][0];
    expect(envio.destino).toBe('grupo');
    expect(envio.encolar).toBe(false);
    expect(envio.cuerpo.parseMode).toBe('HTML');
    expect(envio.cuerpo.texto).toContain('INV-0001');
    expect(envio.cuerpo.texto).toContain('Lote 1');
  });

  it('el reporte de abiertas ignora las cerradas', async () => {
    servicio.listarTomasFisicas.mockResolvedValue([toma('0001'), toma('0002', 'cerrada')]);
    servicio.obtenerTomaFisica.mockImplementation(async (id: string) => toma(id));
    const r = await enviarReporteTomasFisicas({ tipo: 'abiertas' });
    expect(r.tomas).toBe(1);
    expect(servicio.obtenerTomaFisica).toHaveBeenCalledTimes(1);
  });

  it('informa toma_no_encontrada sin enviar nada', async () => {
    servicio.obtenerTomaFisica.mockResolvedValue(null);
    const r = await enviarReporteTomasFisicas({ tipo: 'toma', tomaId: 'x' });
    expect(r).toMatchObject({ ok: false, motivo: 'toma_no_encontrada' });
    expect(enviarAvisoN8n).not.toHaveBeenCalled();
  });

  it('informa no_configurado si el webhook del grupo está apagado', async () => {
    env.ENV.N8N_WEBHOOK_GRUPO = '';
    const r = await enviarReporteTomasFisicas({ tipo: 'abiertas' });
    expect(r).toMatchObject({ ok: false, motivo: 'no_configurado' });
    expect(enviarAvisoN8n).not.toHaveBeenCalled();
  });

  it('informa fallo_envio cuando n8n rechaza el mensaje', async () => {
    servicio.obtenerTomaFisica.mockResolvedValue(toma('0001'));
    enviarAvisoN8n.mockResolvedValue({ ok: false });
    const r = await enviarReporteTomasFisicas({ tipo: 'toma', tomaId: 'x' });
    expect(r).toMatchObject({ ok: false, motivo: 'fallo_envio', enviados: 0 });
  });

  it('no lanza si la lectura de datos falla', async () => {
    servicio.obtenerTomaFisica.mockRejectedValue(new Error('bd caída'));
    const r = await enviarReporteTomasFisicas({ tipo: 'toma', tomaId: 'x' });
    expect(r).toMatchObject({ ok: false, motivo: 'fallo_envio' });
  });

  describe('fallos parciales y registro', () => {
    const muchasLineas = Array.from({ length: 200 }, (_, i) => ({
      productoNombre: `Producto ${i} ${'x'.repeat(40)}`, loteNombre: null, stockTeorico: 1, stockReal: 0, diferencia: 0, cantidadPesajes: 0,
    }));
    const sinEspera = { dormir: async () => undefined };

    it('fallo a mitad de camino: informa enviados > 0, motivo fallo_envio y deja un warn con usuario y alcance', async () => {
      servicio.resumenTomaFisica.mockResolvedValue(muchasLineas);
      servicio.obtenerTomaFisica.mockResolvedValue(toma('0001'));
      enviarAvisoN8n.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: true }).mockResolvedValue({ ok: false });
      const r = await enviarReporteTomasFisicas({ tipo: 'toma', tomaId: 'toma-1' }, 'user-9', sinEspera);
      expect(r).toMatchObject({ ok: false, motivo: 'fallo_envio', enviados: 2, corte: 'fallo' });
      expect(r.total).toBeGreaterThan(2);
      expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-9', alcance: 'toma-1', enviados: 2, total: r.total }));
      expect(logger.info).not.toHaveBeenCalled();
    });

    it('un envío completo se registra con info y el alcance "abiertas"', async () => {
      servicio.listarTomasFisicas.mockResolvedValue([toma('0001')]);
      servicio.obtenerTomaFisica.mockResolvedValue(toma('0001'));
      await enviarReporteTomasFisicas({ tipo: 'abiertas' }, 'user-1', sinEspera);
      expect(logger.info).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1', alcance: 'abiertas', enviados: 1, total: 1 }));
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it('nunca manda más de 15 mensajes aunque la toma tenga cientos de líneas', async () => {
      servicio.resumenTomaFisica.mockResolvedValue(Array.from({ length: 3000 }, (_, i) => ({ ...muchasLineas[0], productoNombre: `P${i} ${'y'.repeat(40)}` })));
      servicio.obtenerTomaFisica.mockResolvedValue(toma('0001'));
      const r = await enviarReporteTomasFisicas({ tipo: 'toma', tomaId: 'x' }, 'u', sinEspera);
      expect(r).toMatchObject({ ok: true, total: 15, enviados: 15 });
      expect(enviarAvisoN8n).toHaveBeenCalledTimes(15);
    });

    it('un error inesperado se registra con usuario y alcance', async () => {
      servicio.obtenerTomaFisica.mockRejectedValue(new Error('bd caída'));
      await enviarReporteTomasFisicas({ tipo: 'toma', tomaId: 'x' }, 'u2');
      expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u2', alcance: 'x', mensaje: 'bd caída' }));
    });
  });
});
