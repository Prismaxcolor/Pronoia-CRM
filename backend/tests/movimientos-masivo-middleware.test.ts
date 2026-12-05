import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventEmitter } from 'node:events';

/** El middleware de avisos con `res.json` simulado: solo las acciones masivas omiten el aviso en una respuesta `repetida`. */

const env = vi.hoisted(() => ({
  ENV: { GRUPO_NOTIFICACIONES_ACTIVAS: true, GRUPO_EVENTOS_SILENCIADOS: [] as string[], GRUPO_INCLUIR_RUIDOSOS: false },
}));
vi.mock('../src/config/env.js', () => env);
vi.mock('@vercel/functions', () => ({ waitUntil: vi.fn() }));
const servicio = vi.hoisted(() => ({
  construirPayloadGrupo: vi.fn(async () => null),
  notificarGrupo: vi.fn(async () => undefined),
}));
vi.mock('../src/services/grupo-notificar-service.js', () => ({
  construirPayloadGrupo: servicio.construirPayloadGrupo,
  notificarGrupo: servicio.notificarGrupo,
  etiquetaPreviaParaBorrado: () => null,
  fotoPreviaParaEdicion: () => null,
}));

import { notificarGrupoMiddleware } from '../src/middlewares/notificar-grupo.js';

function ejecutar(ruta: string, cuerpo: unknown, status = 200) {
  const res = Object.assign(new EventEmitter(), { statusCode: 200, json(_c: unknown) { return this; } });
  notificarGrupoMiddleware({ method: 'POST', originalUrl: ruta, body: {}, user: { sub: 'u1', rol: 'superadmin' } } as never, res as never, vi.fn());
  res.statusCode = status;
  res.json(cuerpo);
  res.emit('finish');
}
const esperar = () => new Promise(r => setTimeout(r, 20));

beforeEach(() => { servicio.construirPayloadGrupo.mockClear(); });

describe('aviso en respuestas repetidas', () => {
  it('acción masiva con primer éxito: avisa', async () => {
    ejecutar('/api/cochinito/masivo/movimientos/anular', { aplicados: 2, solicitados: 2 });
    await esperar();
    expect(servicio.construirPayloadGrupo).toHaveBeenCalledTimes(1);
  });

  it('acción masiva con repetida:true: NO vuelve a avisar (las tres)', async () => {
    for (const r of ['anular', 'categoria', 'nota']) ejecutar(`/api/cochinito/masivo/movimientos/${r}`, { aplicados: 2, solicitados: 2, repetida: true });
    await esperar();
    expect(servicio.construirPayloadGrupo).not.toHaveBeenCalled();
  });

  it('ruta NO masiva con repetida:true: SÍ avisa (si la función murió antes de avisar, el reintento es la única oportunidad)', async () => {
    ejecutar('/api/pagos/multiple', { grupoId: 'g1', repetida: true });
    await esperar();
    expect(servicio.construirPayloadGrupo).toHaveBeenCalledTimes(1);
  });
});
