import { describe, it, expect } from 'vitest';
import { ATAJOS_INICIO, GRIS_NO_SELECCIONADA, colorSegunSeleccion, etiquetaOjoCuenta } from '../../frontend/src/features/wallet/inicio-estado-cuenta';
import { accionOjoDeCuenta } from '../../frontend/src/features/wallet/wallet-cuentas-logica';
import { agruparCuentas } from '../../frontend/src/features/wallet/wallet-grupos';
import type { Banca } from '../../shared/types/index.js';
import {
  PREFS_POR_DEFECTO, alternarId, alternarVariasEnSeleccion, esModoMultiple, estadoTrasCambio, idsSeleccionables, claveSeleccionWallet, depurarSeleccion, estadoCuentaEnSeleccion, leerPrefs,
  leerSeleccion, mantenerCuenta, prefsDeLectura, serializarSeleccion, textoCuentasSeleccionadas, tocarCuenta,
} from '../../frontend/src/features/wallet/wallet-prefs';

describe('selección global de cuentas: lectura y escritura persistente', () => {
  it('la clave es una por usuario y distinta de la de preferencias', () => {
    expect(claveSeleccionWallet('u1')).toBe('wallet-seleccion:u1');
    expect(claveSeleccionWallet(undefined)).toBe('wallet-seleccion:anonimo');
    expect(claveSeleccionWallet('u1')).not.toBe(claveSeleccionWallet('u2'));
  });

  it('sin texto, o con texto roto o de otro tipo, no hay selección (= Todo)', () => {
    expect(leerSeleccion(null)).toEqual([]);
    expect(leerSeleccion('')).toEqual([]);
    expect(leerSeleccion('{no es json')).toEqual([]);
    expect(leerSeleccion('{"a":1}')).toEqual([]);
    expect(leerSeleccion('"a"')).toEqual([]);
  });

  it('descarta lo que no es texto, los textos vacíos y los repetidos, conservando el orden', () => {
    expect(leerSeleccion(JSON.stringify(['b', 3, null, '', 'a', 'b', { x: 1 }]))).toEqual(['b', 'a']);
  });

  it('ida y vuelta: lo que se guarda se lee igual', () => {
    const ids = ['c1', 'c2'];
    expect(leerSeleccion(serializarSeleccion(ids))).toEqual(ids);
    expect(leerSeleccion(serializarSeleccion([]))).toEqual([]);
  });
});

describe('tocar una cuenta (selección única que se mueve)', () => {
  it('sin selección, tocar una cuenta la deja como única seleccionada', () => {
    expect(tocarCuenta([], 'a', false)).toEqual(['a']);
  });

  it('con otra cuenta seleccionada, la selección se MUEVE (no suma)', () => {
    expect(tocarCuenta(['a'], 'b', false)).toEqual(['b']);
  });

  it('tocar de nuevo la cuenta ya seleccionada no la quita', () => {
    expect(tocarCuenta(['a'], 'a', false)).toEqual(['a']);
  });

  it('en modo múltiple tocar suma y volver a tocar quita', () => {
    expect(tocarCuenta(['a', 'b'], 'c', true)).toEqual(['a', 'b', 'c']);
    expect(tocarCuenta(['a', 'b'], 'b', true)).toEqual(['a']);
  });

  it('en modo múltiple, quitar la última cuenta deja "Todo" (vacío)', () => {
    expect(tocarCuenta(['a'], 'a', true)).toEqual([]);
  });

  it('no muta la entrada', () => {
    const entrada = ['a', 'b'];
    tocarCuenta(entrada, 'c', true);
    tocarCuenta(entrada, 'a', true);
    tocarCuenta(entrada, 'z', false);
    expect(entrada).toEqual(['a', 'b']);
  });
});

describe('mantener pulsada una cuenta (pulsación larga, ~900 ms)', () => {
  it('suma la cuenta a la selección sin quitar las que ya estaban', () => {
    expect(mantenerCuenta([], 'a')).toEqual(['a']);
    expect(mantenerCuenta(['a'], 'b')).toEqual(['a', 'b']);
  });

  it('mantener una cuenta ya seleccionada no la quita ni la duplica', () => {
    expect(mantenerCuenta(['a', 'b'], 'a')).toEqual(['a', 'b']);
  });
});

describe('alternar varias cuentas a la vez', () => {
  it('si no están todas, las suma (sin duplicar)', () => {
    expect(alternarVariasEnSeleccion(['a'], ['a', 'b', 'c'])).toEqual(['a', 'b', 'c']);
  });

  it('si ya están todas, las quita', () => {
    expect(alternarVariasEnSeleccion(['a', 'b', 'c'], ['b', 'c'])).toEqual(['a']);
  });

  it('una lista vacía no cambia nada y los ids repetidos cuentan una vez', () => {
    expect(alternarVariasEnSeleccion(['a'], [])).toEqual(['a']);
    expect(alternarVariasEnSeleccion([], ['x', 'x'])).toEqual(['x']);
  });
});

describe('depurar la selección contra las cuentas que existen', () => {
  it('quita los ids que ya no existen (archivadas, sin permiso, borradas) y conserva el orden', () => {
    expect(depurarSeleccion(['a', 'zzz', 'b'], ['b', 'a', 'c'])).toEqual(['a', 'b']);
  });

  it('si no queda ninguna válida, vuelve a "Todo"', () => {
    expect(depurarSeleccion(['x', 'y'], ['a'])).toEqual([]);
  });
});

describe('estado de cada cuenta frente a la selección (color o gris)', () => {
  it('sin selección todas quedan en su color normal', () => {
    expect(estadoCuentaEnSeleccion(new Set(), 'a')).toBe('sin-seleccion');
  });

  it('con selección, la elegida queda en color y las demás en gris', () => {
    const sel = new Set(['a']);
    expect(estadoCuentaEnSeleccion(sel, 'a')).toBe('seleccionada');
    expect(estadoCuentaEnSeleccion(sel, 'b')).toBe('gris');
  });
});

describe('texto de la píldora de selección múltiple', () => {
  it('singular y plural', () => {
    expect(textoCuentasSeleccionadas(1)).toBe('1 cuenta seleccionada');
    expect(textoCuentasSeleccionadas(2)).toBe('2 cuentas seleccionadas');
    expect(textoCuentasSeleccionadas(15)).toBe('15 cuentas seleccionadas');
  });
});

describe('PRIVACIDAD: migración de la preferencia "ocultar monto por cuenta"', () => {
  it('quien tenía alguna cuenta oculta pasa a "Ocultar cantidades" global: ningún monto queda visible por sorpresa', () => {
    const p = leerPrefs(JSON.stringify({ ocultarCantidades: false, cuentasOcultas: ['x'], gruposColapsados: ['efectivo'] }));
    expect(p.ocultarCantidades).toBe(true);
    expect(p.gruposColapsados).toEqual(['efectivo']);
  });

  it('con cuentas ocultas de cualquier forma no vacía también se enmascara (criterio conservador)', () => {
    expect(leerPrefs(JSON.stringify({ cuentasOcultas: [7] })).ocultarCantidades).toBe(true);
  });

  it('sin cuentas ocultas no se cambia nada: visible sigue visible y oculto sigue oculto', () => {
    expect(leerPrefs(JSON.stringify({ ocultarCantidades: false, cuentasOcultas: [] })).ocultarCantidades).toBe(false);
    expect(leerPrefs(JSON.stringify({ ocultarCantidades: false })).ocultarCantidades).toBe(false);
    expect(leerPrefs(JSON.stringify({ ocultarCantidades: true, cuentasOcultas: [] })).ocultarCantidades).toBe(true);
  });

  it('la preferencia migrada ya no conserva la lista por cuenta', () => {
    const p = leerPrefs(JSON.stringify({ ocultarCantidades: false, cuentasOcultas: ['x'] }));
    expect('cuentasOcultas' in p).toBe(false);
    expect(JSON.parse(JSON.stringify(p))).toEqual({ ocultarCantidades: true, gruposColapsados: [] });
  });

  it('texto roto o ausente vuelve a los valores por defecto (sin enmascarar, como antes)', () => {
    expect(leerPrefs(null)).toEqual(PREFS_POR_DEFECTO);
    expect(leerPrefs('{roto')).toEqual(PREFS_POR_DEFECTO);
    expect(leerPrefs('7')).toEqual(PREFS_POR_DEFECTO);
  });

  it('la lectura para pantallas compartidas ya no enmascara por cuenta: solo el interruptor global', () => {
    const l = prefsDeLectura({ ocultarCantidades: true, gruposColapsados: [] });
    expect(l.ocultarCantidades).toBe(true);
    expect('cuentasOcultas' in l).toBe(false);
    expect(prefsDeLectura(PREFS_POR_DEFECTO).ocultarCantidades).toBe(false);
  });
});

describe('color del mosaico según la selección', () => {
  const propio = { color: '#43A047', textoOscuro: false };

  it('sin selección o elegida conserva su color; fuera de la selección pasa al gris de la app (#6F6F6F)', () => {
    expect(colorSegunSeleccion(propio, 'sin-seleccion')).toBe(propio);
    expect(colorSegunSeleccion(propio, 'seleccionada')).toBe(propio);
    expect(colorSegunSeleccion(propio, 'gris')).toBe(GRIS_NO_SELECCIONADA);
    expect(GRIS_NO_SELECCIONADA.color).toBe('#6F6F6F');
  });

  it('el texto del ojo habla de seleccionar, nunca de ocultar montos', () => {
    expect(etiquetaOjoCuenta('Caja', 'sin-seleccion', false)).toBe('Seleccionar solo Caja');
    expect(etiquetaOjoCuenta('Caja', 'gris', true)).toBe('Sumar Caja a la selección');
    expect(etiquetaOjoCuenta('Caja', 'seleccionada', true)).toBe('Quitar Caja de la selección');
    for (const e of ['sin-seleccion', 'gris', 'seleccionada'] as const) {
      expect(etiquetaOjoCuenta('Caja', e, false).toLowerCase()).not.toContain('ocultar');
      expect(etiquetaOjoCuenta('Caja', e, false).toLowerCase()).not.toContain('monto');
    }
  });
});

describe('atajos del Inicio', () => {
  it('son solo los que existen en la Wallet de Pronoia, con su ruta', () => {
    expect(ATAJOS_INICIO.map(a => a.clave)).toEqual(['cuentas', 'saldo', 'tasas']);
    expect(ATAJOS_INICIO.map(a => a.to)).toEqual(['/wallet/cuentas', '/wallet/estadisticas?t=saldo', '/wallet/tasas']);
  });
});

describe('pantalla Cuentas: agrupación por tipo en orden fijo', () => {
  const banca = (id: string, extra: Partial<Banca>): Banca => ({ id, nombre: id, tipo: 'efectivo', saldo: 0, moneda: 'USD', descripcion: '', archivada: false, ...extra });

  it('Efectivo, Cuenta corriente, Cuenta de ahorros, Inversiones y Cuenta general, sin importar el orden de llegada', () => {
    const secciones = agruparCuentas([
      banca('binance', { tipo: 'exchange' }),
      banca('nf', { grupoWallet: 'inversiones' }),
      banca('oro', { grupoWallet: 'ahorros' }),
      banca('citi', { tipo: 'banco_internacional' }),
      banca('caja'),
    ]);
    expect(secciones.map(s => s.grupo.etiqueta)).toEqual(['Efectivo', 'Cuenta corriente', 'Cuenta de ahorros', 'Inversiones', 'Cuenta general']);
  });

  it('dentro de cada grupo respeta el orden recibido (el orden manual de cuentas)', () => {
    const [efectivo] = agruparCuentas([banca('c3'), banca('c1'), banca('c2')]);
    expect(efectivo.cuentas.map(c => c.id)).toEqual(['c3', 'c1', 'c2']);
  });
});

describe('modo múltiple forzado (pulsación larga) no se queda pegado', () => {
  const vacio = { ids: [] as string[], multipleForzado: false };

  it('la pulsación larga con una sola cuenta entra en modo múltiple', () => {
    const e = estadoTrasCambio(vacio, mantenerCuenta([], 'a'), true);
    expect(e).toEqual({ ids: ['a'], multipleForzado: true });
    expect(esModoMultiple(e)).toBe(true);
  });

  it('con 2 o más cuentas es múltiple aunque no esté forzado', () => {
    expect(esModoMultiple({ ids: ['a', 'b'], multipleForzado: false })).toBe(true);
    expect(esModoMultiple({ ids: ['a'], multipleForzado: false })).toBe(false);
  });

  it('al quitar la última cuenta con alternar, el modo forzado se apaga', () => {
    const forzado = estadoTrasCambio(vacio, ['a'], true);
    const vaciado = estadoTrasCambio(forzado, alternarId(forzado.ids, 'a'));
    expect(vaciado).toEqual({ ids: [], multipleForzado: false });
    // y la siguiente cuenta tocada entra en modo normal: se mueve, no se suma
    const siguiente = estadoTrasCambio(vaciado, tocarCuenta(vaciado.ids, 'b', esModoMultiple(vaciado)));
    expect(esModoMultiple(siguiente)).toBe(false);
  });

  it('se apaga también al vaciar con alternarVarias, con "establecer" vacío y al depurar ids viejos', () => {
    const forzado = estadoTrasCambio(vacio, ['a', 'b'], true);
    expect(estadoTrasCambio(forzado, alternarVariasEnSeleccion(forzado.ids, ['a', 'b'])).multipleForzado).toBe(false);
    expect(estadoTrasCambio(forzado, []).multipleForzado).toBe(false);
    expect(estadoTrasCambio(forzado, depurarSeleccion(forzado.ids, ['z'])).multipleForzado).toBe(false);
  });

  it('mientras queda alguna cuenta, el modo forzado se conserva', () => {
    const forzado = estadoTrasCambio(vacio, ['a', 'b'], true);
    const quitaUna = estadoTrasCambio(forzado, alternarId(forzado.ids, 'b'));
    expect(quitaUna).toEqual({ ids: ['a'], multipleForzado: true });
    expect(esModoMultiple(quitaUna)).toBe(true);
  });

  it('un estado con ids vacíos nunca cuenta como múltiple aunque venga con la marca (derivado, no pegado)', () => {
    expect(esModoMultiple({ ids: [], multipleForzado: true })).toBe(false);
  });

  it('no muta el estado anterior', () => {
    const e = Object.freeze({ ids: Object.freeze(['a']) as unknown as string[], multipleForzado: true });
    expect(() => estadoTrasCambio(e, [])).not.toThrow();
    expect(e.ids).toEqual(['a']);
  });
});

describe('la selección global solo admite cuentas no archivadas', () => {
  it('idsSeleccionables deja fuera las archivadas', () => {
    expect(idsSeleccionables([{ id: 'a', archivada: false }, { id: 'x', archivada: true }, { id: 'b' }])).toEqual(['a', 'b']);
  });
  it('depurar contra las seleccionables saca de lo guardado el id archivado', () => {
    const disponibles = idsSeleccionables([{ id: 'a' }, { id: 'x', archivada: true }]);
    expect(depurarSeleccion(['a', 'x'], disponibles)).toEqual(['a']);
  });
});

describe('ojo de una cuenta en Cuentas', () => {
  it('una cuenta archivada abre su detalle y no entra a la selección global', () => {
    expect(accionOjoDeCuenta({ archivada: true })).toBe('abrir-detalle');
    expect(accionOjoDeCuenta({ archivada: false })).toBe('seleccionar');
  });
});
