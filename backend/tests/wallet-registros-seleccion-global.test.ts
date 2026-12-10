import { describe, it, expect } from 'vitest';
import { bancaInicialDeSeleccion } from '../../frontend/src/features/wallet/wallet-cuentas-logica';
import { cuentasComoFiltroPropio, cuentasEfectivas, repartirEleccionCuentas } from '../../frontend/src/features/wallet/registros/registros-seleccion';

describe('REG-29: cuentas efectivas de Registros (URL manda sobre la selección global)', () => {
  it('sin parámetro ni selección global: sin filtro (Todo)', () => {
    expect(cuentasEfectivas(undefined, [])).toEqual({ ids: [], origen: 'ninguna' });
  });

  it('sin parámetro `banca`: usa la selección global', () => {
    expect(cuentasEfectivas(undefined, ['a', 'b'])).toEqual({ ids: ['a', 'b'], origen: 'global' });
  });

  it('con parámetro `banca`: manda sobre la selección global', () => {
    expect(cuentasEfectivas('x', ['a', 'b'])).toEqual({ ids: ['x'], origen: 'url' });
  });

  it('el parámetro admite varias cuentas, sin vacíos ni repetidas', () => {
    expect(cuentasEfectivas('x, y,,x', ['a'])).toEqual({ ids: ['x', 'y'], origen: 'url' });
  });

  it('un parámetro vacío o solo comas se trata como ausente', () => {
    expect(cuentasEfectivas('', ['a'])).toEqual({ ids: ['a'], origen: 'global' });
    expect(cuentasEfectivas(',,', [])).toEqual({ ids: [], origen: 'ninguna' });
  });

  it('descarta de la selección global las cuentas que ya no existen', () => {
    expect(cuentasEfectivas(undefined, ['a', 'fantasma'], ['a', 'b'])).toEqual({ ids: ['a'], origen: 'global' });
  });

  it('si la selección global solo tenía cuentas inexistentes, vuelve a Todo', () => {
    expect(cuentasEfectivas(undefined, ['fantasma'], ['a'])).toEqual({ ids: [], origen: 'ninguna' });
  });

  it('el parámetro de la URL no se depura (conserva el comportamiento anterior)', () => {
    expect(cuentasEfectivas('fantasma', ['a'], ['a'])).toEqual({ ids: ['fantasma'], origen: 'url' });
  });

  it('mientras no se conocen las cuentas disponibles no se depura', () => {
    expect(cuentasEfectivas(undefined, ['a'], undefined)).toEqual({ ids: ['a'], origen: 'global' });
  });

  it('no muta los arreglos recibidos', () => {
    const global = Object.freeze(['a', 'b']);
    const disponibles = Object.freeze(['a']);
    expect(() => cuentasEfectivas(undefined, global, disponibles)).not.toThrow();
  });
});

describe('D-17: cuenta inicial del modal de crear', () => {
  it('con exactamente una cuenta seleccionada, esa', () => {
    expect(bancaInicialDeSeleccion(['a'])).toBe('a');
  });
  it('con ninguna o varias, ninguna (nunca la primera de la lista)', () => {
    expect(bancaInicialDeSeleccion([])).toBeUndefined();
    expect(bancaInicialDeSeleccion(['a', 'b'])).toBeUndefined();
  });
});

describe('"Limpiar filtros" no borra la selección global', () => {
  it('solo las cuentas del parámetro de la URL cuentan como filtro propio', () => {
    expect(cuentasComoFiltroPropio(cuentasEfectivas('x,y', ['a']))).toBe(2);
    expect(cuentasComoFiltroPropio(cuentasEfectivas(undefined, ['a', 'b']))).toBe(0);
    expect(cuentasComoFiltroPropio(cuentasEfectivas(undefined, []))).toBe(0);
  });
});

describe('PRIVACIDAD/selección: dónde se guarda la elección del filtro de cuentas', () => {
  const activas = ['a', 'b', 'c'];

  it('solo cuentas no archivadas: va a la selección global y quita ?banca=', () => {
    expect(repartirEleccionCuentas(['a', 'b'], activas, 'ninguna')).toEqual({ global: ['a', 'b'], banca: undefined });
  });

  it('con una archivada, solo va a la URL y la global NO se toca', () => {
    expect(repartirEleccionCuentas(['a', 'arch'], activas, 'global')).toEqual({ global: null, banca: 'a,arch' });
    expect(repartirEleccionCuentas(['arch'], activas, 'ninguna')).toEqual({ global: null, banca: 'arch' });
  });

  it('una cuenta desconocida tampoco entra a la global', () => {
    expect(repartirEleccionCuentas(['fantasma'], activas, 'ninguna')).toEqual({ global: null, banca: 'fantasma' });
  });

  it('vaciar con el filtro viniendo de la URL solo quita el parámetro (la global queda)', () => {
    expect(repartirEleccionCuentas([], activas, 'url')).toEqual({ global: null, banca: undefined });
  });

  it('vaciar con el filtro viniendo de la global (o sin filtro) la vacía', () => {
    expect(repartirEleccionCuentas([], activas, 'global')).toEqual({ global: [], banca: undefined });
    expect(repartirEleccionCuentas([], activas, 'ninguna')).toEqual({ global: [], banca: undefined });
  });

  it('al sacar la archivada y quedar solo activas, vuelve a la global y quita ?banca=', () => {
    expect(repartirEleccionCuentas(['a'], activas, 'url')).toEqual({ global: ['a'], banca: undefined });
  });

  it('sin saber aún las cuentas disponibles no bloquea; quita repetidas y no muta la entrada', () => {
    const entrada = Object.freeze(['a', 'a', 'b']);
    expect(repartirEleccionCuentas(entrada, undefined, 'ninguna')).toEqual({ global: ['a', 'b'], banca: undefined });
  });

  it('la global guardada con a,b no se contamina al filtrar por una archivada', () => {
    const global = ['a', 'b'];
    const r = repartirEleccionCuentas(['arch'], activas, 'global');
    expect(r.global).toBeNull();
    expect(cuentasEfectivas(r.banca, global, activas)).toEqual({ ids: ['arch'], origen: 'url' });
    // al quitar el parámetro, vuelve la global intacta
    expect(cuentasEfectivas(undefined, global, activas)).toEqual({ ids: ['a', 'b'], origen: 'global' });
  });
});
