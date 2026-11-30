import { describe, it, expect } from 'vitest';
import {
  CADUCIDAD_DUDA_MS, borrarDuda, entradaDeFallo, estadoInicialIntento, guardarDuda, leerDudaReciente, puedeIniciar,
  cuerpoParaEnviar, ejecutarSinFallar, textoDudaPrevia, transicionIntento, type AlmacenDuda, type CuerpoEnvio, type EntradaIntento, type EstadoIntento,
} from '../../frontend/src/features/cochinito/formulario/intentos-logica';

/** Generador de ids determinista que cuenta cuántas veces se pidió uno nuevo. */
const generador = () => {
  let n = 0;
  return { nuevo: () => `id-nuevo-${++n}`, pedidos: () => n };
};
const correr = (inicial: EstadoIntento, entradas: EntradaIntento[]) => {
  const g = generador();
  const estado = entradas.reduce((e, x) => transicionIntento(e, x, g.nuevo), inicial);
  return { estado, idsNuevos: g.pedidos() };
};
const base = estadoInicialIntento('id-1');
const duda = (extra: Partial<EstadoIntento> = {}): EstadoIntento => ({ id: 'id-1', enDuda: true, bloqueado: true, enVuelo: false, urls: null, cuerpo: null, ...extra });
const URLS = ['https://x/1.jpg'];

describe('iniciar y doble pulsación', () => {
  it('iniciar marca el envío en vuelo; una segunda pulsación no puede empezar otro', () => {
    const e = transicionIntento(base, { tipo: 'iniciar' }, generador().nuevo);
    expect(e.enVuelo).toBe(true);
    expect(puedeIniciar(e)).toBe(false);
    expect(transicionIntento(e, { tipo: 'iniciar' }, generador().nuevo)).toBe(e);
  });

  it('terminado el envío (cualquiera) se puede volver a pulsar', () => {
    for (const fin of [{ tipo: 'exito' }, { tipo: 'desconocido' }, { tipo: 'rechazo', status: 409 }, { tipo: 'fallo-subida' }] as EntradaIntento[]) {
      const { estado } = correr(base, [{ tipo: 'iniciar' }, fin]);
      expect(puedeIniciar(estado), fin.tipo).toBe(true);
    }
  });
});

describe('éxito', () => {
  it('limpia la duda y el bloqueo (incluida una respuesta repetida) y conserva el id', () => {
    const { estado, idsNuevos } = correr(duda({ urls: URLS, enVuelo: true }), [{ tipo: 'exito' }]);
    expect(estado).toEqual({ id: 'id-1', enDuda: false, bloqueado: false, enVuelo: false, urls: null, cuerpo: null });
    expect(idsNuevos).toBe(0);
  });
});

describe('resultado desconocido (red caída, tiempo agotado, 5xx, 408, 409 "en proceso", éxito sin movimiento)', () => {
  it('conserva el id, bloquea la edición y guarda las URLs ya subidas', () => {
    const { estado, idsNuevos } = correr(base, [{ tipo: 'iniciar' }, { tipo: 'desconocido', urls: URLS }]);
    expect(estado).toEqual({ id: 'id-1', enDuda: true, bloqueado: true, enVuelo: false, urls: URLS, cuerpo: null });
    expect(idsNuevos).toBe(0);
  });

  it('un segundo desconocido mantiene las URLs del primero si el nuevo no trae', () => {
    const { estado } = correr(duda({ urls: URLS }), [{ tipo: 'iniciar' }, { tipo: 'desconocido' }]);
    expect(estado.urls).toEqual(URLS);
  });
});

describe('rechazo del servidor SIN duda previa', () => {
  it.each([400, 404, 422])('%s (validación): id NUEVO y se puede editar', status => {
    const { estado, idsNuevos } = correr(base, [{ tipo: 'iniciar' }, { tipo: 'rechazo', status }]);
    expect(estado).toEqual({ id: 'id-nuevo-1', enDuda: false, bloqueado: false, enVuelo: false, urls: null, cuerpo: null });
    expect(idsNuevos).toBe(1);
  });

  it.each([401, 403, 409, 429, 413, 402])('%s: el id NO rota (el rechazo no prueba nada sobre otros intentos) y no se bloquea', status => {
    const { estado, idsNuevos } = correr(base, [{ tipo: 'iniciar' }, { tipo: 'rechazo', status }]);
    expect(estado).toEqual({ id: 'id-1', enDuda: false, bloqueado: false, enVuelo: false, urls: null, cuerpo: null });
    expect(idsNuevos).toBe(0);
  });

  it('un rechazo sin código tampoco rota el id', () => {
    expect(correr(base, [{ tipo: 'rechazo' }]).idsNuevos).toBe(0);
  });
});

describe('NUEVO-2: un fallo del reintento NO borra la duda', () => {
  it.each([400, 401, 403, 404, 409, 422, 429])('rechazo %s con duda previa: mismo id, sigue en duda y bloqueado', status => {
    const { estado, idsNuevos } = correr(duda({ urls: URLS }), [{ tipo: 'iniciar' }, { tipo: 'rechazo', status }]);
    expect(estado).toEqual({ id: 'id-1', enDuda: true, bloqueado: true, enVuelo: false, urls: URLS, cuerpo: null });
    expect(idsNuevos).toBe(0);
  });

  it('fallo de subida con duda previa: mismo id, sigue en duda y bloqueado', () => {
    const { estado, idsNuevos } = correr(duda({ urls: URLS }), [{ tipo: 'iniciar' }, { tipo: 'fallo-subida' }]);
    expect(estado).toMatchObject({ id: 'id-1', enDuda: true, bloqueado: true, urls: URLS });
    expect(idsNuevos).toBe(0);
  });

  it('fallo de subida SIN duda: mismo id (nada salió) y se puede corregir', () => {
    const { estado } = correr(base, [{ tipo: 'iniciar' }, { tipo: 'fallo-subida' }]);
    expect(estado).toMatchObject({ id: 'id-1', enDuda: false, bloqueado: false });
  });

  it('secuencia: red cae → reintento falla por 401 → red vuelve → reintento OK, siempre con el MISMO id', () => {
    const g = generador();
    const pasos: EntradaIntento[] = [
      { tipo: 'iniciar' }, { tipo: 'desconocido', urls: URLS },
      { tipo: 'iniciar' }, { tipo: 'rechazo', status: 401 },
      { tipo: 'iniciar' }, { tipo: 'exito' },
    ];
    const ids: string[] = [];
    pasos.reduce((e, x) => { const n = transicionIntento(e, x, g.nuevo); ids.push(n.id); return n; }, base);
    expect(new Set(ids)).toEqual(new Set(['id-1']));
    expect(g.pedidos()).toBe(0);
  });

  it('secuencia: red cae → reintento rechazado 422 → sigue en duda (no se rota) hasta éxito o descarte', () => {
    const { estado, idsNuevos } = correr(base, [
      { tipo: 'iniciar' }, { tipo: 'desconocido' }, { tipo: 'iniciar' }, { tipo: 'rechazo', status: 422 }, { tipo: 'iniciar' }, { tipo: 'rechazo', status: 429 },
    ]);
    expect(estado).toMatchObject({ id: 'id-1', enDuda: true, bloqueado: true });
    expect(idsNuevos).toBe(0);
  });

  it('secuencia: duda → reintento ok (repetida) → el formulario queda limpio y listo', () => {
    const { estado } = correr(base, [{ tipo: 'iniciar' }, { tipo: 'desconocido', urls: URLS }, { tipo: 'iniciar' }, { tipo: 'exito' }]);
    expect(estado).toEqual({ id: 'id-1', enDuda: false, bloqueado: false, enVuelo: false, urls: null, cuerpo: null });
  });
});

describe('NUEVO-1: el 409 "en proceso" es desconocido, no definitivo', () => {
  it('secuencia: POST cortado → Guardar mientras el servidor procesa (409 en proceso) → mismo id y bloqueado', () => {
    // El servicio clasifica el 409 con `reintentar: true` como desconocido (ver wallet-formulario-correcciones).
    const { estado, idsNuevos } = correr(base, [
      { tipo: 'iniciar' }, { tipo: 'desconocido' }, { tipo: 'iniciar' }, entradaDeFallo({ desconocido: true, status: 409 }),
    ]);
    expect(estado).toMatchObject({ id: 'id-1', enDuda: true, bloqueado: true });
    expect(idsNuevos).toBe(0);
  });

  it('entradaDeFallo clasifica: subida, desconocido y rechazo', () => {
    expect(entradaDeFallo({ desconocido: false, subida: true })).toEqual({ tipo: 'fallo-subida', urls: undefined });
    expect(entradaDeFallo({ desconocido: true, subida: true, urls: URLS })).toEqual({ tipo: 'fallo-subida', urls: URLS });
    expect(entradaDeFallo({ desconocido: true, urls: URLS })).toEqual({ tipo: 'desconocido', urls: URLS });
    expect(entradaDeFallo({ desconocido: false, status: 422 })).toEqual({ tipo: 'rechazo', status: 422, urls: undefined });
  });
});

describe('descartar', () => {
  it('es la única salida consciente de la duda: estado nuevo con id nuevo', () => {
    const { estado, idsNuevos } = correr(duda({ urls: URLS }), [{ tipo: 'descartar' }]);
    expect(estado).toEqual({ id: 'id-nuevo-1', enDuda: false, bloqueado: false, enVuelo: false, urls: null, cuerpo: null });
    expect(idsNuevos).toBe(1);
  });
});

describe('la máquina no muta el estado anterior', () => {
  it('devuelve objetos nuevos', () => {
    const antes = Object.freeze({ ...duda({ urls: URLS }) });
    expect(() => transicionIntento(antes, { tipo: 'rechazo', status: 401 }, generador().nuevo)).not.toThrow();
    expect(() => transicionIntento(antes, { tipo: 'desconocido' }, generador().nuevo)).not.toThrow();
    expect(() => transicionIntento(antes, { tipo: 'exito' }, generador().nuevo)).not.toThrow();
  });
});

describe('duda persistida entre cierre y reapertura', () => {
  const almacen = (): AlmacenDuda & { datos: Record<string, string> } => {
    const datos: Record<string, string> = {};
    return { datos, getItem: c => datos[c] ?? null, setItem: (c, v) => { datos[c] = v; }, removeItem: c => { delete datos[c]; } };
  };
  const roto: AlmacenDuda = {
    getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); }, removeItem: () => { throw new Error('x'); },
  };
  const t0 = 1_000_000_000_000;

  it('al reabrir con una duda reciente del mismo usuario se avisa', () => {
    const a = almacen();
    guardarDuda(a, 'u1', { en: t0, resumen: 'Gasto de $100,00' });
    expect(leerDudaReciente(a, 'u1', t0 + 60_000)).toEqual({ en: t0, resumen: 'Gasto de $100,00' });
  });

  it('no se mezcla entre usuarios', () => {
    const a = almacen();
    guardarDuda(a, 'u1', { en: t0, resumen: 'x' });
    expect(leerDudaReciente(a, 'u2', t0 + 1000)).toBeNull();
  });

  it('caduca pasados 30 minutos (y un reloj raro no la hace eterna)', () => {
    const a = almacen();
    guardarDuda(a, 'u1', { en: t0, resumen: 'x' });
    expect(leerDudaReciente(a, 'u1', t0 + CADUCIDAD_DUDA_MS)).not.toBeNull();
    expect(leerDudaReciente(a, 'u1', t0 + CADUCIDAD_DUDA_MS + 1)).toBeNull();
    expect(leerDudaReciente(a, 'u1', t0 - 5000)).toBeNull();
  });

  it('borrarDuda la quita', () => {
    const a = almacen();
    guardarDuda(a, 'u1', { en: t0, resumen: 'x' });
    borrarDuda(a, 'u1');
    expect(leerDudaReciente(a, 'u1', t0)).toBeNull();
  });

  it('datos corruptos, sin almacén, sin usuario o con almacén bloqueado: sin aviso y sin lanzar', () => {
    const a = almacen();
    a.datos['pronoia.formulario.envio-en-duda.u1'] = '{no es json';
    expect(leerDudaReciente(a, 'u1', t0)).toBeNull();
    a.datos['pronoia.formulario.envio-en-duda.u1'] = JSON.stringify({ en: 'ayer', resumen: 5 });
    expect(leerDudaReciente(a, 'u1', t0)).toBeNull();
    expect(leerDudaReciente(null, 'u1', t0)).toBeNull();
    expect(leerDudaReciente(a, undefined, t0)).toBeNull();
    expect(() => guardarDuda(roto, 'u1', { en: t0, resumen: 'x' })).not.toThrow();
    expect(() => borrarDuda(roto, 'u1')).not.toThrow();
    expect(leerDudaReciente(roto, 'u1', t0)).toBeNull();
    expect(() => guardarDuda(null, 'u1', { en: t0, resumen: 'x' })).not.toThrow();
  });

  it('el texto del aviso dice qué fue y hace cuánto', () => {
    expect(textoDudaPrevia({ en: t0, resumen: 'Gasto de $100,00' }, t0 + 5 * 60_000)).toContain('Gasto de $100,00');
    expect(textoDudaPrevia({ en: t0, resumen: 'x' }, t0 + 5 * 60_000)).toContain('hace 5 min');
    expect(textoDudaPrevia({ en: t0, resumen: 'x' }, t0 + 1000)).toContain('hace un momento');
  });
});

const cuerpo = (montoDestino: number, comision = false): CuerpoEnvio => ({
  datos: {
    tipo: 'transferencia', bancaId: 'b1', bancaDestinoId: 'b2', monto: 100, montoDestino, moneda: 'USD', descripcion: '', referencia: '',
    fecha: '2026-11-20', registradoPor: 'u1', entidadId: '', categoriaId: null, llevaComision: comision ? true : undefined, clientRequestId: 'id-1',
  },
  mesa: { activa: false, form: { cambistaId: '' } as never },
  monedaDestino: 'VES',
});

describe('el cuerpo del primer intento en duda se congela', () => {
  it('queda guardado al pasar a duda y no cambia con los reintentos fallidos', () => {
    const primero = cuerpo(3650);
    const { estado } = correr(base, [
      { tipo: 'iniciar' }, { tipo: 'desconocido', cuerpo: primero },
      { tipo: 'iniciar' }, { tipo: 'rechazo', status: 401 }, { tipo: 'iniciar' }, { tipo: 'desconocido', cuerpo: cuerpo(3700) },
    ]);
    expect(estado.cuerpo).toBe(primero);
  });

  it('tasa o comisión refrescadas entre intentos: el reintento en duda manda el MISMO cuerpo', () => {
    const primero = cuerpo(3650);
    const { estado } = correr(base, [{ tipo: 'iniciar' }, { tipo: 'desconocido', cuerpo: primero }]);
    const recalculado = cuerpo(3712.5, true);
    expect(cuerpoParaEnviar(estado, recalculado)).toBe(primero);
    expect(cuerpoParaEnviar(estado, recalculado).datos.montoDestino).toBe(3650);
  });

  it('sin duda se usa el cuerpo nuevo; tras éxito, descartar o rotar se olvida el congelado', () => {
    const nuevo = cuerpo(3712.5);
    expect(cuerpoParaEnviar(base, nuevo)).toBe(nuevo);
    for (const fin of [{ tipo: 'exito' }, { tipo: 'descartar' }] as EntradaIntento[]) {
      const { estado } = correr(base, [{ tipo: 'iniciar' }, { tipo: 'desconocido', cuerpo: cuerpo(1) }, fin]);
      expect(estado.cuerpo, fin.tipo).toBeNull();
    }
    expect(correr(base, [{ tipo: 'iniciar' }, { tipo: 'rechazo', status: 422 }]).estado.cuerpo).toBeNull();
  });

  it('"Ya revisé Registros: no se guardó" (descartar sin cerrar) deja editable, con id nuevo y sin cuerpo congelado', () => {
    const { estado, idsNuevos } = correr(base, [{ tipo: 'iniciar' }, { tipo: 'desconocido', cuerpo: cuerpo(1), urls: URLS }, { tipo: 'rechazo', status: 400 }, { tipo: 'descartar' }]);
    expect(estado).toEqual({ id: 'id-nuevo-1', enDuda: false, bloqueado: false, enVuelo: false, urls: null, cuerpo: null });
    expect(idsNuevos).toBe(1);
  });
});

describe('efectos tras un éxito confirmado', () => {
  it('ejecuta todos aunque uno lance y NUNCA lanza (no reclasifica un movimiento ya guardado)', () => {
    const llamadas: string[] = [];
    expect(() => ejecutarSinFallar([
      () => llamadas.push('cuenta'),
      () => { throw new Error('toast roto'); },
      () => { llamadas.push('onCreado'); throw new Error('onCreado roto'); },
      () => llamadas.push('categoria'),
    ])).not.toThrow();
    expect(llamadas).toEqual(['cuenta', 'onCreado', 'categoria']);
  });

  it('el estado de la máquina tras éxito no depende de que los efectos fallen', () => {
    const { estado } = correr(base, [{ tipo: 'iniciar' }, { tipo: 'exito' }]);
    expect(() => ejecutarSinFallar([() => { throw new Error('x'); }])).not.toThrow();
    expect(estado.enDuda).toBe(false);
  });
});

describe('marca "en vuelo" persistida (la página muere con el POST en camino)', () => {
  const almacen = (): AlmacenDuda & { datos: Record<string, string> } => {
    const datos: Record<string, string> = {};
    return { datos, getItem: c => datos[c] ?? null, setItem: (c, v) => { datos[c] = v; }, removeItem: c => { delete datos[c]; } };
  };
  const t0 = 1_000_000_000_000;

  it('al iniciar se guarda con id, fase y resumen (sin payload ni URLs); al reabrir se lee', () => {
    const a = almacen();
    guardarDuda(a, 'u1', { en: t0, fase: 'en-vuelo', id: 'id-1', resumen: 'Gasto de $100,00' });
    const crudo = a.datos['pronoia.formulario.envio-en-duda.u1']!;
    expect(Object.keys(JSON.parse(crudo)).sort()).toEqual(['en', 'fase', 'id', 'resumen']);
    expect(leerDudaReciente(a, 'u1', t0 + 1000)).toEqual({ en: t0, fase: 'en-vuelo', id: 'id-1', resumen: 'Gasto de $100,00' });
  });

  it('un resultado desconocido la convierte en duda (misma clave, fase "duda")', () => {
    const a = almacen();
    guardarDuda(a, 'u1', { en: t0, fase: 'en-vuelo', id: 'id-1', resumen: 'x' });
    guardarDuda(a, 'u1', { en: t0 + 5000, fase: 'duda', id: 'id-1', resumen: 'x' });
    expect(leerDudaReciente(a, 'u1', t0 + 6000)?.fase).toBe('duda');
    expect(Object.keys(a.datos)).toHaveLength(1);
  });

  it('un resultado definitivo (éxito o rechazo sin duda previa) la borra', () => {
    const a = almacen();
    guardarDuda(a, 'u1', { en: t0, fase: 'en-vuelo', id: 'id-1', resumen: 'x' });
    borrarDuda(a, 'u1');
    expect(leerDudaReciente(a, 'u1', t0 + 1000)).toBeNull();
  });

  it('caduca a los 30 min y es por usuario', () => {
    const a = almacen();
    guardarDuda(a, 'u1', { en: t0, fase: 'en-vuelo', id: 'id-1', resumen: 'x' });
    expect(leerDudaReciente(a, 'u1', t0 + CADUCIDAD_DUDA_MS + 1)).toBeNull();
    expect(leerDudaReciente(a, 'u2', t0 + 1000)).toBeNull();
  });

  it('formatos antiguos (sin fase ni id) siguen leyéndose; una fase rara se ignora', () => {
    const a = almacen();
    a.datos['pronoia.formulario.envio-en-duda.u1'] = JSON.stringify({ en: t0, resumen: 'x', fase: 'rara', id: 5 });
    expect(leerDudaReciente(a, 'u1', t0 + 1000)).toEqual({ en: t0, resumen: 'x' });
  });

  it('sin almacén disponible no lanza ni inventa avisos', () => {
    expect(() => guardarDuda(null, 'u1', { en: t0, fase: 'en-vuelo', resumen: 'x' })).not.toThrow();
    expect(leerDudaReciente(null, 'u1', t0)).toBeNull();
  });
});
