import { describe, it, expect } from 'vitest';
import {
  MAX_ANULAR_SELECCION, MAX_CATEGORIA_SELECCION, MS_PULSACION_LARGA, TAMANO_LOTE_ANULAR, TAMANO_LOTE_CATEGORIA, alternarId,
  cancelaPorMovimiento, combinarInformes, congelarMovimientos, crearGestorIdLote, depurarSeleccion, dividirEnLotes, enmascararNumeros,
  evaluarSeleccion, idsAplicados, idsUnicosDeFilas, mismosIds, quitarIds, resumenAnulacion, seleccionarTodo, textoAvisosPorGrupo, textoConteo,
} from '../../frontend/src/features/wallet/registros/registros-seleccion-multiple';
import { MENSAJE_PUEDE_ESTAR_GUARDADO, procesarLotes, type RespuestaEnvio } from '../../frontend/src/features/wallet/registros/registros-lotes';
import type { ContextoAcciones } from '../../frontend/src/features/wallet/registros/registros-acciones';
import type { FilaVirtual } from '../../frontend/src/features/wallet/registros/registros-patas';
import * as compartido from '../../shared/types/movimientos-masivo';
import type { Movimiento } from '../../shared/types/index.js';

const mov = (id: string, extra: Partial<Movimiento> = {}): Movimiento => ({
  id, tipo: 'egreso', monto: 10, moneda: 'USD', descripcion: '', bancaOrigenId: 'a', bancaDestinoId: null,
  fecha: '2026-11-11', referencia: '', registradoPor: 'u', proveedorId: null, clienteId: null, montoUsd: null,
  montoDestino: null, creadoEn: '2026-11-11T10:00:00Z', subtipo: null, numero: null, numeroSistema: null, grupoId: null,
  comprobantes: [], anulado: false, anuladoMotivo: null, anuladoEn: null, anuladoPor: null, ...extra,
});
const fila = (m: Movimiento, pata: FilaVirtual['pata'] = 'unica'): FilaVirtual => ({
  clave: `${m.id}:${pata}`, movimiento: m, pata, bancaId: m.bancaOrigenId, monto: m.monto, moneda: m.moneda,
  estadoCobro: 'normal', faltaCobrar: null, usd: m.monto, sumable: true,
});
const CTX: ContextoAcciones = { puedeEditar: true, puedeVerMesa: true, hayCategorias: true, cuentasNoEditables: new Set() };

describe('constantes', () => {
  it('la pulsación larga es de 900 ms y el tope de anulación coincide con shared', () => {
    expect(MS_PULSACION_LARGA).toBe(900);
    expect(MAX_ANULAR_SELECCION).toBe(compartido.MAX_SELECCION_MASIVA);
    expect(MAX_CATEGORIA_SELECCION).toBe(compartido.MAX_SELECCION_CATEGORIA);
    expect(TAMANO_LOTE_ANULAR).toBe(compartido.MAX_MASIVO_POR_ITEM);
    expect(TAMANO_LOTE_CATEGORIA).toBe(compartido.MAX_MASIVO_CATEGORIA);
    expect(TAMANO_LOTE_ANULAR).toBeLessThanOrEqual(10);
  });
});

describe('cancelaPorMovimiento', () => {
  it('un temblor pequeño no cancela; arrastrar sí (scroll)', () => {
    expect(cancelaPorMovimiento(3, 4)).toBe(false);
    expect(cancelaPorMovimiento(0, 14)).toBe(true);
    expect(cancelaPorMovimiento(-12, 0)).toBe(true);
  });
});

describe('selección', () => {
  it('alternarId agrega y quita sin mutar', () => {
    const vacia: ReadonlySet<string> = new Set();
    const una = alternarId(vacia, 'a');
    expect([...una]).toEqual(['a']);
    expect(vacia.size).toBe(0);
    expect(alternarId(una, 'a').size).toBe(0);
  });

  it('una transferencia (dos patas) es UN registro seleccionable', () => {
    const t = mov('t', { tipo: 'transferencia', bancaDestinoId: 'b' });
    const filas = [fila(t, 'destino'), fila(t, 'origen'), fila(mov('e'))];
    expect(idsUnicosDeFilas(filas)).toEqual(['t', 'e']);
    expect([...seleccionarTodo(filas)]).toEqual(['t', 'e']);
  });

  it('depurarSeleccion quita lo que ya no está visible y conserva la referencia si nada cambia', () => {
    const sel: ReadonlySet<string> = new Set(['a', 'b']);
    expect(depurarSeleccion(sel, new Set(['a', 'b', 'c']))).toBe(sel);
    expect([...depurarSeleccion(sel, new Set(['b']))]).toEqual(['b']);
  });
});

describe('evaluarSeleccion', () => {
  it('egresos manuales: categoría, nota y anular disponibles (superadmin)', () => {
    const e = evaluarSeleccion([mov('1'), mov('2')], CTX, true);
    expect(e.anular).toHaveLength(2);
    expect(e.categoria).toHaveLength(2);
    expect(e.nota).toHaveLength(2);
    expect(e.tipoCategoria).toBe('egreso');
  });

  it('anular y nota son solo del superadmin; categoría sí para quien edita', () => {
    const e = evaluarSeleccion([mov('1')], CTX, false);
    expect(e.anular).toHaveLength(0);
    expect(e.nota).toHaveLength(0);
    expect(e.categoria).toHaveLength(1);
    expect(e.motivoSinAnular).toMatch(/superadmin/i);
  });

  it('excluye anulados, comisiones, movimientos de pagos y cuentas sin autorización', () => {
    const lista = [
      mov('ok'), mov('anulado', { anulado: true }), mov('com', { comisionDeId: 'x' }), mov('pago', { subtipo: 'pago', grupoId: 'g' }),
      mov('sin', { bancaOrigenId: 'z' }),
    ];
    const e = evaluarSeleccion(lista, { ...CTX, cuentasNoEditables: new Set(['z']) }, true);
    expect(e.anular.map(m => m.id)).toEqual(['ok']);
    expect(e.categoria.map(m => m.id)).toEqual(['ok']);
    expect(e.excluidos).toBe(4);
  });

  it('las transferencias se anulan pero no llevan categoría', () => {
    const t = mov('t', { tipo: 'transferencia', bancaDestinoId: 'b' });
    const e = evaluarSeleccion([t], CTX, true);
    expect(e.anular).toHaveLength(1);
    expect(e.categoria).toHaveLength(0);
  });

  it('mezclar ingresos y egresos deja la categoría sin tipo común', () => {
    const e = evaluarSeleccion([mov('1'), mov('2', { tipo: 'ingreso' })], CTX, true);
    expect(e.tipoCategoria).toBe('mixto');
  });

  it('sin permiso de editar no hay ninguna acción masiva', () => {
    const e = evaluarSeleccion([mov('1')], { ...CTX, puedeEditar: false }, true);
    expect(e.categoria).toHaveLength(0);
  });

  it('pasar el tope de anulación lo deja sin anular/nota con motivo, pero la categoría sigue (tope propio)', () => {
    const muchos = Array.from({ length: MAX_ANULAR_SELECCION + 1 }, (_, i) => mov(`m${i}`));
    const e = evaluarSeleccion(muchos, CTX, true);
    expect(e.anular).toHaveLength(0);
    expect(e.nota).toHaveLength(0);
    expect(e.motivoSinAnular).toContain(String(MAX_ANULAR_SELECCION));
    expect(e.categoria).toHaveLength(MAX_ANULAR_SELECCION + 1);
  });

  it('pasar el tope de categoría la deja sin ofrecer, con motivo', () => {
    const muchos = Array.from({ length: MAX_CATEGORIA_SELECCION + 1 }, (_, i) => mov(`m${i}`));
    const e = evaluarSeleccion(muchos, CTX, false);
    expect(e.categoria).toHaveLength(0);
    expect(e.motivoSinCategoria).toContain(String(MAX_CATEGORIA_SELECCION));
    expect(evaluarSeleccion(muchos.slice(0, MAX_CATEGORIA_SELECCION), CTX, false).categoria).toHaveLength(MAX_CATEGORIA_SELECCION);
  });
});

describe('resumenAnulacion', () => {
  it('suma por moneda sin mezclarlas y redondea a centavos', () => {
    const lista = [mov('1', { monto: 0.1 }), mov('2', { monto: 0.2 }), mov('3', { monto: 1500, moneda: 'VES' })];
    const r = resumenAnulacion(lista, false);
    expect(r).toContain('Vas a anular 3 registros');
    expect(r).toContain('$0,30');
    expect(r).toMatch(/1\.500,00/);
  });

  it('con "Ocultar cantidades" no muestra ningún monto', () => {
    const r = resumenAnulacion([mov('1', { monto: 123.45 })], true);
    expect(r).toBe('Vas a anular 1 registro.');
  });

  it('singular y plural', () => {
    expect(textoConteo(1)).toBe('1 registro');
    expect(textoConteo(12)).toBe('12 registros');
  });
});

describe('crearGestorIdLote', () => {
  it('repite el id mientras la firma no cambie (doble clic) y genera otro si cambia', () => {
    let n = 0;
    const g = crearGestorIdLote(() => `id-${n += 1}`);
    expect(g.para('a|b|x')).toBe('id-1');
    expect(g.para('a|b|x')).toBe('id-1');
    expect(g.para('a|b|y')).toBe('id-2');
  });

  it('olvidar fuerza un id nuevo tras un lote terminado', () => {
    let n = 0;
    const g = crearGestorIdLote(() => `id-${n += 1}`);
    g.para('f');
    g.olvidar();
    expect(g.para('f')).toBe('id-2');
  });
});

describe('lotes divididos por el cliente', () => {
  it('dividirEnLotes parte la lista en tandas del tamaño pedido, en orden, sin mutar', () => {
    const ids = Array.from({ length: 25 }, (_, i) => `m${i}`);
    const lotes = dividirEnLotes(ids, TAMANO_LOTE_ANULAR);
    expect(lotes.map(l => l.length)).toEqual([10, 10, 5]);
    expect(lotes.flat()).toEqual(ids);
    expect(ids).toHaveLength(25);
  });

  it('una lista vacía no genera lotes y un tamaño inválido se rechaza', () => {
    expect(dividirEnLotes([], 10)).toEqual([]);
    expect(() => dividirEnLotes(['a'], 0)).toThrow();
  });

  it('cada lote lleva su PROPIO clientRequestId y reintentar el mismo lote repite el suyo', () => {
    let n = 0;
    const gestores = dividirEnLotes(['a', 'b', 'c'], 1).map(() => crearGestorIdLote(() => `id-${n += 1}`));
    const ids = gestores.map((g, i) => g.para(`lote-${i}`));
    expect(new Set(ids).size).toBe(3);
    expect(gestores[1].para('lote-1')).toBe(ids[1]);
  });

  it('combinarInformes suma lo aplicado y lo rechazado de todos los lotes, en orden', () => {
    const informe = (aplicados: string[], rechazados: string[], advertencia?: string) => ({
      operacion: 'anular' as const, solicitados: aplicados.length + rechazados.length, aplicados: aplicados.length, rechazados: rechazados.length,
      resultados: [
        ...aplicados.map(id => ({ id, estado: 'aplicado' as const, motivo: null, codigo: null })),
        ...rechazados.map(id => ({ id, estado: 'rechazado' as const, motivo: 'No', codigo: 409 })),
      ],
      ...(advertencia ? { advertencia } : {}),
    });
    const total = combinarInformes('anular', [informe(['a', 'b'], ['c']), informe(['d'], [], 'sin historial')]);
    expect(total).toMatchObject({ operacion: 'anular', solicitados: 4, aplicados: 3, rechazados: 1, advertencia: 'sin historial' });
    expect(total.resultados.map(r => r.id)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('selección congelada al abrir el diálogo', () => {
  it('congelarMovimientos devuelve una copia inmutable: cambios posteriores de la lista no la alteran', () => {
    const original = [mov('1'), mov('2')];
    const copia = congelarMovimientos(original);
    original.push(mov('3'));
    expect(copia.map(m => m.id)).toEqual(['1', '2']);
    expect(Object.isFrozen(copia)).toBe(true);
  });

  it('mismosIds detecta que la lista viva ya no es la que se confirmó (sin importar el orden)', () => {
    const congelada = congelarMovimientos([mov('1'), mov('2')]);
    expect(mismosIds(congelada, [mov('2'), mov('1')])).toBe(true);
    expect(mismosIds(congelada, [mov('1')])).toBe(false);
    expect(mismosIds(congelada, [mov('1'), mov('3')])).toBe(false);
  });
});

describe('privacidad en los motivos del servidor', () => {
  it('enmascarar números oculta cifras de los motivos de las RPC', () => {
    expect(enmascararNumeros('Saldo insuficiente: disponible 1.250,50 de 3000')).not.toMatch(/\d/);
    expect(enmascararNumeros('Este movimiento ya fue anulado.')).toBe('Este movimiento ya fue anulado.');
  });
});

describe('procesarLotes (envío en serie)', () => {
  const informeOk = (ids: readonly string[]) => ({
    operacion: 'anular' as const, solicitados: ids.length, aplicados: ids.length, rechazados: 0,
    resultados: ids.map(id => ({ id, estado: 'aplicado' as const, motivo: null, codigo: null })),
  });
  const base = (enviar: (ids: readonly string[], id: string) => Promise<RespuestaEnvio>, previos: Array<ReturnType<typeof informeOk> | null> = []) => ({
    operacion: 'anular' as const, lotes: [['a', 'b'], ['c'], ['d']], previos, idDe: (i: number) => `req-${i}`, enviar,
  });

  it('envía los lotes en serie, cada uno con su id, y avisa el avance', async () => {
    const llamadas: Array<[readonly string[], string]> = [];
    const avance: number[] = [];
    const r = await procesarLotes({ ...base(async (ids, id) => { llamadas.push([ids, id]); return informeOk(ids); }), alAvanzar: h => avance.push(h) });
    expect(llamadas).toEqual([[['a', 'b'], 'req-0'], [['c'], 'req-1'], [['d'], 'req-2']]);
    expect(avance).toEqual([1, 2, 3]);
    expect(r.error).toBeNull();
    expect(combinarInformes('anular', r.informes as never[])).toMatchObject({ solicitados: 4, aplicados: 4 });
  });

  it('un corte de red detiene el proceso con "puede que ya se haya guardado" y conserva lo hecho; reintentar sigue donde quedó con el mismo id', async () => {
    let falla = true;
    const llamadas: string[] = [];
    const enviar = async (ids: readonly string[], id: string): Promise<RespuestaEnvio> => {
      llamadas.push(id);
      if (id === 'req-1' && falla) return { error: 'Failed to fetch', desconocido: true };
      return informeOk(ids);
    };
    const primero = await procesarLotes(base(enviar));
    expect(primero.error).toBe(MENSAJE_PUEDE_ESTAR_GUARDADO);
    expect(primero.informes.map(Boolean)).toEqual([true]);
    falla = false;
    const segundo = await procesarLotes(base(enviar, primero.informes as never[]));
    expect(llamadas).toEqual(['req-0', 'req-1', 'req-1', 'req-2']);
    expect(segundo.error).toBeNull();
    expect(segundo.informes.every(Boolean)).toBe(true);
  });

  it('un lote rechazado entero (409) cuenta como rechazado y sigue con los demás', async () => {
    const enviar = async (ids: readonly string[], id: string): Promise<RespuestaEnvio> =>
      id === 'req-0' ? { error: 'No se anuló ningún registro. Motivos: Saldo (2)', desconocido: false, status: 409 } : informeOk(ids);
    const r = await procesarLotes(base(enviar));
    expect(r.error).toBeNull();
    const total = combinarInformes('anular', r.informes as never[]);
    expect(total).toMatchObject({ solicitados: 4, aplicados: 2, rechazados: 2 });
    expect(total.resultados[0].motivo).toContain('Saldo');
  });

  it('un rechazo de permisos (403) detiene todo sin enviar más lotes', async () => {
    const llamadas: string[] = [];
    const r = await procesarLotes(base(async (_i, id) => { llamadas.push(id); return { error: 'Solo un superadmin', desconocido: false, status: 403 }; }));
    expect(r.error).toBe('Solo un superadmin');
    expect(llamadas).toEqual(['req-0']);
  });

  it('no manda de nuevo un lote que ya tiene informe', async () => {
    const llamadas: string[] = [];
    await procesarLotes(base(async (ids, id) => { llamadas.push(id); return informeOk(ids); }, [informeOk(['a', 'b']), null]));
    expect(llamadas).toEqual(['req-1', 'req-2']);
  });
});

describe('fallo parcial: qué se actualiza al cerrar el diálogo', () => {
  const informe = (aplicados: string[], rechazados: string[]) => ({
    operacion: 'anular' as const, solicitados: aplicados.length + rechazados.length, aplicados: aplicados.length, rechazados: rechazados.length,
    resultados: [
      ...aplicados.map(id => ({ id, estado: 'aplicado' as const, motivo: null, codigo: null })),
      ...rechazados.map(id => ({ id, estado: 'rechazado' as const, motivo: 'No', codigo: 409 })),
    ],
  });

  it('idsAplicados junta solo los registros realmente aplicados de los informes hechos (ignora lotes pendientes)', () => {
    expect(idsAplicados([informe(['a', 'b'], ['c']), null, informe(['d'], [])])).toEqual(['a', 'b', 'd']);
    expect(idsAplicados([])).toEqual([]);
    expect(idsAplicados([informe([], ['x'])])).toEqual([]);
  });

  it('quitarIds saca de la selección lo ya aplicado sin mutar y conserva el resto (para que no queden como vigentes)', () => {
    const sel: ReadonlySet<string> = new Set(['a', 'b', 'c']);
    const nueva = quitarIds(sel, ['a', 'c', 'zzz']);
    expect([...nueva]).toEqual(['b']);
    expect(sel.size).toBe(3);
  });
});

describe('aviso de varios mensajes al grupo', () => {
  it('avisa cuántos grupos se enviarán cuando la selección pasa del tamaño de una llamada', () => {
    expect(textoAvisosPorGrupo(10, 10)).toBeNull();
    expect(textoAvisosPorGrupo(100, 10)).toMatch(/10 avisos/);
    expect(textoAvisosPorGrupo(11, 10)).toMatch(/2 avisos/);
  });
});

describe('mismosIds también detecta cambios de monto, moneda o estado', () => {
  it('un monto distinto con el mismo id cuenta como lista cambiada', () => {
    const base = congelarMovimientos([mov('1', { monto: 10 })]);
    expect(mismosIds(base, [mov('1', { monto: 10 })])).toBe(true);
    expect(mismosIds(base, [mov('1', { monto: 11 })])).toBe(false);
    expect(mismosIds(base, [mov('1', { monto: 10, moneda: 'VES' })])).toBe(false);
    expect(mismosIds(base, [mov('1', { monto: 10, anulado: true })])).toBe(false);
  });
});
