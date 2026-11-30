import { describe, it, expect } from 'vitest';
import {
  CLAVE_OTROS, ESTADO_DONA_INICIAL, clavesDeSeleccion, egresosDeSeleccion, filasDelNivel, formatearUsdEntero, nombreSeleccion,
  padreVigente, puedeIrMasProfundo, seleccionVigente,
} from '../../frontend/src/features/wallet/estadisticas/estadisticas-dona-profunda';
import { construirLibro, variacionNeto } from '../../frontend/src/features/wallet/estadisticas/estadisticas-libro';
import {
  FILAS_POR_TANDA, filaDeGasto, filaDeMovimiento, filasVisibles, ordenarFilasDialogo,
} from '../../frontend/src/features/wallet/estadisticas/estadisticas-registros-dialogo';
import { pestanaPorDeslizamiento } from '../../frontend/src/features/wallet/estadisticas/estadisticas-deslizar';
import { anchoBarraSaldo, listaSaldoPorCuentas, type SaldoCuenta } from '../../frontend/src/features/wallet/estadisticas/estadisticas-saldos';
import { rutaDeFila } from '../../frontend/src/features/wallet/estadisticas/estadisticas-gastos';
import { normalizarEnlace, rutaEstadisticasGastos, rutaRegistros } from '../../frontend/src/features/wallet/estadisticas/estadisticas-enlaces';
import {
  agruparPorCategoria, conVariacion, diasEnRango, tablaEfectivo, totalesFlujo, variacion, type FlujoPreparado, type MovUsd,
} from '../../frontend/src/features/wallet/estadisticas/estadisticas-logica';
import { rangoDePeriodo } from '../../frontend/src/features/wallet/wallet-periodos';
import type { CategoriaWallet } from '../../shared/types/index.js';

let n = 0;
const mu = (extra: Partial<MovUsd>): MovUsd => ({
  id: `m${++n}`, dia: '2026-11-05', usd: 10, categoriaId: null, bancaId: 'b1', descripcion: '', proveedorId: null, clienteId: null, subtipo: null, ...extra,
});
const cat = (id: string, nombre: string, padreId: string | null = null, tipo: CategoriaWallet['tipo'] = 'EGRESO'): CategoriaWallet => ({
  id, nombre, tipo, color: '#112233', padreId, activo: true, imagenUrl: null, creadoEn: '',
});
const indice = (cs: CategoriaWallet[]) => new Map(cs.map(c => [c.id, c]));
const flujo = (ingresos: MovUsd[], egresos: MovUsd[]): FlujoPreparado => ({ ingresos, egresos, traspasos: 0, sinEquivalente: 0, sinEquivalenteEgresos: 0 });

// --------------------------------------------------------------------------------------------------------------
describe('EST-14 dona con "Ir más profundo"', () => {
  const cs = indice([
    cat('fin', 'Gastos financieros'), cat('imp', 'Impuestos', 'fin'), cat('nom', 'Nómina', 'fin'),
    cat('otr', 'Otros'), cat('falt', 'Faltante', 'otr'), cat('com', 'Comida'),
  ]);
  const egresos = [
    mu({ categoriaId: 'imp', usd: 9500.1 }), mu({ categoriaId: 'nom', usd: 6122.3 }), mu({ categoriaId: 'fin', usd: 100 }),
    mu({ categoriaId: 'falt', usd: 2500 }), mu({ categoriaId: 'com', usd: 40 }),
  ];
  const filas = agruparPorCategoria(egresos, cs);

  it('el nivel inicial es una porción por categoría padre, de mayor a menor, y la mayor viene seleccionada', () => {
    expect(filasDelNivel(filas, null).map(f => f.nombre)).toEqual(['Gastos financieros', 'Otros', 'Comida']);
    expect(seleccionVigente(filas, null)).toBe('fin');
  });
  it('"Ir más profundo" baja a las hijas del padre; el gasto directo de la padre aparece como "(sin subcategoría)"', () => {
    const hijas = filasDelNivel(filas, 'fin');
    expect(hijas.map(f => f.nombre)).toEqual(['Impuestos', 'Nómina', 'Gastos financieros (sin subcategoría)']);
    expect(hijas.reduce((s, f) => s + f.usd, 0)).toBeCloseTo(15722.4, 2);
  });
  it('si el padre ya no existe (cambió el período) vuelve al nivel de categorías', () => {
    expect(filasDelNivel(filas, 'borrada').map(f => f.clave)).toEqual(['fin', 'otr', 'com']);
    expect(padreVigente(filas, 'borrada')).toBeNull();
    expect(padreVigente(filas, 'com')).toBeNull(); // sin hijas: no hay nivel que mostrar
    expect(padreVigente(filas, 'fin')).toBe('fin');
  });
  it('solo se puede bajar con una porción que tenga hijas y desde el nivel de categorías', () => {
    expect(puedeIrMasProfundo(filas, ESTADO_DONA_INICIAL)).toBe(true);
    expect(puedeIrMasProfundo(filas, { padre: null, seleccion: 'com' })).toBe(false);
    expect(puedeIrMasProfundo(filas, { padre: 'fin', seleccion: null })).toBe(false); // ya está abajo: el botón es "Atrás"
    expect(puedeIrMasProfundo([], ESTADO_DONA_INICIAL)).toBe(false);
  });
  it('una selección que ya no existe cae a la mayor', () => {
    expect(seleccionVigente(filas, 'ya-no-existe')).toBe('fin');
    expect(seleccionVigente([], 'x')).toBeNull();
  });
  it('el nombre de la selección rotula Tendencia y Top', () => {
    expect(nombreSeleccion(filas, 'otr')).toBe('Otros');
    expect(nombreSeleccion(filas, null)).toBe('Gastos financieros');
    expect(nombreSeleccion([], null)).toBeNull();
  });
  it('Tendencia y Top se filtran a la porción seleccionada (nivel de categorías)', () => {
    const r = egresosDeSeleccion(egresos, cs, filas, ESTADO_DONA_INICIAL);
    expect(r.map(e => e.categoriaId).sort()).toEqual(['fin', 'imp', 'nom']);
    expect(egresosDeSeleccion(egresos, cs, filas, { padre: null, seleccion: 'otr' }).map(e => e.categoriaId)).toEqual(['falt']);
  });
  it('y a la subcategoría seleccionada tras bajar de nivel', () => {
    expect(egresosDeSeleccion(egresos, cs, filas, { padre: 'fin', seleccion: 'imp' }).map(e => e.usd)).toEqual([9500.1]);
    expect(egresosDeSeleccion(egresos, cs, filas, { padre: 'fin', seleccion: 'fin:directo' }).map(e => e.usd)).toEqual([100]);
    // Sin selección explícita, la mayor hija (Impuestos).
    expect(egresosDeSeleccion(egresos, cs, filas, { padre: 'fin', seleccion: null }).map(e => e.categoriaId)).toEqual(['imp']);
  });
  it('sin gastos no filtra nada y no falla', () => {
    expect(egresosDeSeleccion([], cs, [], ESTADO_DONA_INICIAL)).toEqual([]);
  });
  it('"Otros" agrupa lo que pasa del tope de porciones y filtra a todas esas categorías', () => {
    const muchas = Array.from({ length: 10 }, (_, i) => cat(`c${i}`, `Cat ${i}`));
    const idx = indice(muchas);
    const eg = muchas.map((c, i) => mu({ categoriaId: c.id, usd: 100 - i }));
    const f = agruparPorCategoria(eg, idx);
    expect(seleccionVigente(f, CLAVE_OTROS)).toBe(CLAVE_OTROS);
    expect([...clavesDeSeleccion(f, CLAVE_OTROS)]).toEqual(['c8', 'c9']);
    expect(puedeIrMasProfundo(f, { padre: null, seleccion: CLAVE_OTROS })).toBe(false);
    expect(egresosDeSeleccion(eg, idx, f, { padre: null, seleccion: CLAVE_OTROS }).map(e => e.categoriaId)).toEqual(['c8', 'c9']);
    // Con 8 filas o menos no existe "Otros": esa selección cae a la mayor.
    expect(seleccionVigente(f.slice(0, 8), CLAVE_OTROS)).toBe('c0');
  });
  it('la variación del centro sale de comparar contra el período anterior (+54%, > +1000%, sin base)', () => {
    const previas = agruparPorCategoria([mu({ categoriaId: 'imp', usd: 10000 }), mu({ categoriaId: 'com', usd: 40 })], cs);
    const con = conVariacion(filas, previas);
    expect(con.find(f => f.clave === 'fin')?.variacion).toBeCloseTo(((9500.1 + 6122.3 + 100) - 10000) / 10000 * 100, 5);
    expect(con.find(f => f.clave === 'otr')?.variacion).toBeNull(); // no estaba en el período anterior: "---"
    expect(con.find(f => f.clave === 'com')?.variacion).toBe(0);
    expect(conVariacion(filas, null).every(f => f.variacion === null)).toBe(true);
  });
  it('el importe del centro va sin decimales y respeta el signo', () => {
    expect(formatearUsdEntero(25684.02)).toBe('$25.684');
    expect(formatearUsdEntero(2500.4)).toBe('$2.500');
    expect(formatearUsdEntero(0)).toBe('$0');
    expect(formatearUsdEntero(-0.2)).toBe('$0');
    expect(formatearUsdEntero(-1234.6)).toBe('-$1.235');
  });
});

// --------------------------------------------------------------------------------------------------------------
describe('EST-23 / EST-24 Libro de ingresos y gastos', () => {
  const cs = indice([
    cat('ing', 'Ingreso', null, 'INGRESO'),
    cat('inv', 'Inversiones'), cat('comp', 'Compras'), cat('hogar', 'Hogar, jardín', 'comp'), cat('regalos', 'Regalos', 'comp'), cat('viv', 'Vivienda'),
  ]);
  const actual = flujo(
    [mu({ categoriaId: 'ing', usd: 39848 }), mu({ categoriaId: 'inv', usd: 4000 })],
    [mu({ categoriaId: 'hogar', usd: 175 }), mu({ categoriaId: 'regalos', usd: 180 }), mu({ categoriaId: 'comp', usd: 20 })],
  );
  const anterior = flujo([mu({ categoriaId: 'ing', usd: 45800 })], [mu({ categoriaId: 'hogar', usd: 194.44 }), mu({ categoriaId: 'regalos', usd: 2250 })]);
  const libro = construirLibro(actual, anterior, cs);

  it('el neto de cada categoría es con signo: un ingreso en una categoría de gasto le resta al gasto de la sección', () => {
    const inv = libro.gastos.filas.find(f => f.clave === 'inv');
    expect(inv?.neto).toBe(4000); // positivo dentro de Gastos, como "Inversiones 4,000.00" de la app
    expect(libro.gastos.neto).toBe(-375 + 4000);
    expect(libro.ingresos.neto).toBe(39848);
    expect(libro.ingresos.filas[0].clave).toBe('ing');
  });
  it('la cabecera del Libro es el MISMO neto y la MISMA variación que Flujo de caja (no el "+225%" de la app)', () => {
    const t = totalesFlujo(actual);
    const p = totalesFlujo(anterior);
    expect(libro.neto).toBe(t.neto);
    expect(libro.netoAnterior).toBe(p.neto);
    expect(libro.variacionNeto).toBe(variacion(t.neto, p.neto));
    // Caso de la app: neto $8,067.84 contra un neto anterior de ≈ $18,800 da ≈ -57 %; nunca +225 %.
    expect(variacionNeto(8067.84, 18800)).toBeCloseTo(-57.09, 1);
    expect(variacionNeto(8067.84, 18800)).toBeLessThan(0);
  });
  it('variación del neto con período anterior vacío, cero o negativo', () => {
    expect(variacionNeto(100, null)).toBeNull();
    expect(variacionNeto(100, 0)).toBeNull(); // división por cero: "---"
    expect(variacionNeto(0, 0)).toBeNull();
    expect(variacionNeto(100, -50)).toBe(300); // (100 - -50) / |-50|
    expect(variacionNeto(-50, -100)).toBe(50);
    expect(construirLibro(actual, null, cs).variacionNeto).toBeNull();
  });
  it('muestra TODAS las categorías padre aunque valgan 0 y sus subcategorías vacías al expandir', () => {
    expect(libro.gastos.filas.map(f => f.clave)).toContain('viv');
    expect(libro.gastos.filas.find(f => f.clave === 'viv')?.neto).toBe(0);
    const compras = libro.gastos.filas.find(f => f.clave === 'comp');
    expect(compras?.hijas.map(h => h.clave).sort()).toEqual(['comp:directo', 'hogar', 'regalos']);
    const sinVacias = construirLibro(actual, anterior, cs, false);
    expect(sinVacias.gastos.filas.map(f => f.clave)).not.toContain('viv');
  });
  it('la variación por fila de gasto compara el gasto: gastar menos es bajar; sin base es "---"', () => {
    const compras = libro.gastos.filas.find(f => f.clave === 'comp');
    const hogar = compras?.hijas.find(h => h.clave === 'hogar');
    expect(hogar?.variacion).toBeCloseTo(((175 - 194.44) / 194.44) * 100, 5);
    expect(compras?.hijas.find(h => h.clave === 'regalos')?.variacion).toBeCloseTo(-92, 0); // -92 % como "Regalos, alegrías" de la app
    expect(libro.gastos.filas.find(f => f.clave === 'inv')?.variacion).toBeNull(); // no estaba antes
    expect(libro.ingresos.filas[0].variacion).toBeCloseTo(((39848 - 45800) / 45800) * 100, 5);
  });
  it('cada fila guarda sus movimientos para el diálogo "Registros" (incluye los de sus hijas)', () => {
    const compras = libro.gastos.filas.find(f => f.clave === 'comp');
    expect(compras?.movs).toHaveLength(3);
    expect(compras?.hijas.find(h => h.clave === 'hogar')?.movs.map(m => m.firmado)).toEqual([-175]);
  });
  it('un gasto sin categoría va a "Sin categoría" dentro de Gastos y un ingreso sin categoría dentro de Ingresos', () => {
    const l = construirLibro(flujo([mu({ usd: 5 })], [mu({ usd: 7 })]), null, cs, false);
    expect(l.ingresos.filas.map(f => f.nombre)).toEqual(['Sin categoría']);
    expect(l.gastos.filas.map(f => [f.nombre, f.neto])).toEqual([['Sin categoría', -7]]);
  });
  it('período vacío: todo en cero, sin división por cero', () => {
    const l = construirLibro(flujo([], []), flujo([], []), cs);
    expect(l.neto).toBe(0);
    expect(l.variacionNeto).toBeNull();
    expect(l.gastos.variacion).toBeNull();
    expect(l.gastos.filas.every(f => f.neto === 0 && f.variacion === null)).toBe(true);
  });
  it('no muta lo que recibe', () => {
    const copia = JSON.stringify(actual);
    construirLibro(actual, anterior, cs);
    expect(JSON.stringify(actual)).toBe(copia);
  });
});

// --------------------------------------------------------------------------------------------------------------
describe('EST-22 tabla de flujo: Promedio (Día) con la constante única de D-03', () => {
  const hoy = new Date('2026-11-20T00:00:00Z');
  it('30D tiene 31 días: 43.895,01 / 31 = 1.415,97 y 35.827,17 / 31 = 1.155,72 (valores medidos en la app)', () => {
    const dias = diasEnRango(rangoDePeriodo('30D', hoy));
    expect(dias).toBe(31);
    expect(tablaEfectivo([mu({ usd: 43895.01 })], dias).promedioPorDia).toBe(1415.97);
    expect(tablaEfectivo([mu({ usd: 35827.17 })], dias).promedioPorDia).toBe(1155.72);
  });
  it('Promedio (Registro) = total / cantidad (43.895,01 / 22 = 1.995,23)', () => {
    const items = Array.from({ length: 22 }, () => mu({ usd: 43895.01 / 22 }));
    expect(tablaEfectivo(items, 31).promedioPorRegistro).toBe(1995.23);
  });
  it('7D = 8 días y 12S = 85 días como divisores', () => {
    expect(diasEnRango(rangoDePeriodo('7D', hoy))).toBe(8);
    expect(diasEnRango(rangoDePeriodo('12S', hoy))).toBe(85);
  });
  it('sin registros no hay promedios (no ceros engañosos) y días 0 no divide', () => {
    expect(tablaEfectivo([], 31).promedioPorDia).toBeNull();
    expect(tablaEfectivo([mu({ usd: 5 })], 0).promedioPorDia).toBeNull();
  });
  it('redondeo a centavos: 10 / 3 = 3,33', () => {
    expect(tablaEfectivo([mu({ usd: 10 })], 3).promedioPorDia).toBe(3.33);
  });
});

// --------------------------------------------------------------------------------------------------------------
describe('EST-07 lista única de Saldo por cuentas', () => {
  const s = (id: string, saldo: number, usd: number | null = saldo): SaldoCuenta => ({
    id, nombre: id, moneda: 'USD', grupo: 'cajas' as never, color: '#000', colorCuenta: '#000', saldo, usd,
  });
  it('positivas y cero de mayor a menor; bajo "SALDO NEGATIVO" las negativas de mayor a menor magnitud', () => {
    const l = listaSaldoPorCuentas([s('a', 5), s('b', -3), s('c', 100), s('d', 0), s('e', -97650.11), s('f', -8125.95)]);
    expect(l.positivas.map(f => f.id)).toEqual(['c', 'a', 'd']);
    expect(l.negativas.map(f => f.id)).toEqual(['e', 'f', 'b']);
    expect(l.maxPositivo).toBe(100);
    expect(l.maxNegativo).toBe(97650.11);
  });
  it('el ancho de cada barra es relativo al mayor de SU grupo (la mayor negativa = 100 %)', () => {
    const l = listaSaldoPorCuentas([s('a', 100), s('b', 50), s('n1', -200), s('n2', -100)]);
    expect(anchoBarraSaldo(50, l.maxPositivo)).toBe(50);
    expect(anchoBarraSaldo(-100, l.maxNegativo)).toBe(50);
    expect(anchoBarraSaldo(-200, l.maxNegativo)).toBe(100);
  });
  it('casos borde: sin cuentas, todo en cero, sin equivalente en USD', () => {
    expect(listaSaldoPorCuentas([])).toEqual({ positivas: [], negativas: [], maxPositivo: 0, maxNegativo: 0 });
    const ceros = listaSaldoPorCuentas([s('a', 0), s('b', 0)]);
    expect(ceros.maxPositivo).toBe(0);
    expect(anchoBarraSaldo(0, ceros.maxPositivo)).toBe(0);
    expect(anchoBarraSaldo(null, 100)).toBe(0);
    const sinUsd = listaSaldoPorCuentas([s('bs', 10, null), s('u', 5), s('nbs', -1, null), s('nu', -2)]);
    expect(sinUsd.positivas.map(f => f.id)).toEqual(['u', 'bs']);
    expect(sinUsd.negativas.map(f => f.id)).toEqual(['nu', 'nbs']);
  });
  it('no muta la lista recibida', () => {
    const filas = [s('a', 1), s('b', -1)];
    listaSaldoPorCuentas(filas);
    expect(filas.map(f => f.id)).toEqual(['a', 'b']);
  });
});

// --------------------------------------------------------------------------------------------------------------
describe('EST-30 deslizar entre pestañas', () => {
  const tabs = ['saldo', 'flujo', 'gastos'] as const;
  it('deslizar a la izquierda va a la siguiente y a la derecha a la anterior', () => {
    expect(pestanaPorDeslizamiento(tabs, 'flujo', -120, 5)).toBe('gastos');
    expect(pestanaPorDeslizamiento(tabs, 'flujo', 120, -5)).toBe('saldo');
  });
  it('en los extremos no da la vuelta', () => {
    expect(pestanaPorDeslizamiento(tabs, 'gastos', -120, 0)).toBeNull();
    expect(pestanaPorDeslizamiento(tabs, 'saldo', 120, 0)).toBeNull();
  });
  it('un gesto corto o más vertical que horizontal (scroll) no cambia de pestaña', () => {
    expect(pestanaPorDeslizamiento(tabs, 'flujo', -30, 0)).toBeNull();
    expect(pestanaPorDeslizamiento(tabs, 'flujo', -100, 90)).toBeNull();
    expect(pestanaPorDeslizamiento(tabs, 'flujo', -100, 67)).toBeNull(); // |dx| < 1,5 × |dy|
    expect(pestanaPorDeslizamiento(tabs, 'flujo', -100, 66)).toBe('gastos');
  });
  it('valores inválidos o pestaña desconocida no hacen nada', () => {
    expect(pestanaPorDeslizamiento(tabs, 'flujo', NaN, 0)).toBeNull();
    expect(pestanaPorDeslizamiento(tabs, 'otra' as never, -200, 0)).toBeNull();
  });
});

// --------------------------------------------------------------------------------------------------------------
describe('EST-17 / EST-23 filas del diálogo "Registros"', () => {
  it('ordena por monto en USD (valor absoluto) de mayor a menor y, a igual monto, el más reciente primero', () => {
    const filas = ordenarFilasDialogo([
      filaDeGasto(mu({ id: 'a', usd: 10, dia: '2026-11-01' })), filaDeGasto(mu({ id: 'b', usd: 99, dia: '2026-11-02' })),
      filaDeGasto(mu({ id: 'c', usd: 10, dia: '2026-11-09' })),
    ]);
    expect(filas.map(f => f.id)).toEqual(['b', 'c', 'a']);
  });
  it('el gasto va negativo y el ingreso positivo; no muta la entrada', () => {
    expect(filaDeGasto(mu({ usd: 50 })).firmado).toBe(-50);
    const entrada = [filaDeGasto(mu({ usd: 1 })), filaDeGasto(mu({ usd: 2 }))];
    const copia = [...entrada];
    ordenarFilasDialogo(entrada);
    expect(entrada).toEqual(copia);
    const libro = construirLibro(flujo([mu({ usd: 8 })], []), null, new Map(), false);
    expect(filaDeMovimiento(libro.ingresos.filas[0].movs[0]).firmado).toBe(8);
  });
  it('muestra por tandas y nunca más de las que hay', () => {
    expect(filasVisibles(10, 1)).toBe(10);
    expect(filasVisibles(200, 1)).toBe(FILAS_POR_TANDA);
    expect(filasVisibles(200, 2)).toBe(2 * FILAS_POR_TANDA);
    expect(filasVisibles(200, 0)).toBe(FILAS_POR_TANDA);
    expect(filasVisibles(0, 1)).toBe(0);
  });
});

// --------------------------------------------------------------------------------------------------------------
describe('enlaces: período de calendario/rango, cuentas y filtro rápido hacia Registros', () => {
  it('la clave suelta de período sigue funcionando (uso histórico)', () => {
    expect(rutaRegistros({ cat: 'c1', periodo: '30D' })).toBe('/wallet/registros?cat=c1&sinanulados=1&p=30D');
    expect(normalizarEnlace('7D')).toEqual({ periodo: '7D' });
  });
  it('un período de calendario viaja como cal/off y un rango como desde/hasta', () => {
    expect(rutaRegistros({ tipo: 'egreso', periodo: { tipo: 'calendario', unidad: 'mes', desplazamiento: -1 } }))
      .toBe('/wallet/registros?tipo=egreso&sinanulados=1&cal=mes&off=-1');
    expect(rutaRegistros({ periodo: { tipo: 'calendario', unidad: 'semana', desplazamiento: 0 } })).toBe('/wallet/registros?sinanulados=1&cal=semana');
    expect(rutaRegistros({ periodo: { tipo: 'personalizado', rango: { desde: '2026-10-01', hasta: '2026-10-05' } } }))
      .toBe('/wallet/registros?sinanulados=1&desde=2026-10-01&hasta=2026-10-05');
  });
  it('las cuentas del contexto viajan como banca; una cuenta de la fila manda sobre ellas', () => {
    const ctx = { periodo: '30D' as const, cuentas: ['a', 'b'] };
    expect(rutaRegistros({ tipo: 'ingreso', periodo: ctx })).toBe('/wallet/registros?banca=a%2Cb&tipo=ingreso&sinanulados=1&p=30D');
    expect(rutaRegistros({ banca: 'z', periodo: ctx })).toBe('/wallet/registros?banca=z&sinanulados=1&p=30D');
    expect(rutaRegistros({ periodo: { periodo: '30D', cuentas: [] } })).toBe('/wallet/registros?sinanulados=1&p=30D');
  });
  it('el filtro rápido que Registros entiende viaja al final', () => {
    expect(rutaRegistros({ periodo: { periodo: '7D', rapido: 'adjuntos' } })).toBe('/wallet/registros?sinanulados=1&p=7D&rapido=adjuntos');
  });
  it('rutaDeFila usa el mismo contexto', () => {
    expect(rutaDeFila('categoria', { id: 'c1', clave: 'c1' }, { periodo: '30D', cuentas: ['a'] }))
      .toBe('/wallet/registros?cat=c1&banca=a&tipo=egreso&sinanulados=1&p=30D');
  });
  it('INI-19: "Ir más profundo" del Inicio lleva las MISMAS cuentas; sin cuentas elegidas no agrega nada', () => {
    expect(rutaEstadisticasGastos([])).toBe('/wallet/estadisticas?t=gastos');
    expect(rutaEstadisticasGastos(['a', 'b'])).toBe('/wallet/estadisticas?t=gastos&banca=a%2Cb');
    expect(rutaEstadisticasGastos(['a', 'a', '', ' b '])).toBe('/wallet/estadisticas?t=gastos&banca=a%2Cb');
  });
});
