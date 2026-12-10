import { describe, it, expect, afterEach } from 'vitest';
import { avisarAsignaciones, escucharAsignaciones } from '../../frontend/src/features/wallet/etiquetas/asignaciones-eventos';
import {
  lecturaVigente, agruparAsignaciones, agruparSugerencias, alternarValorPersonas, ausenciaConocida, armarSecciones, chipsDeMovimiento, claveRecientes,
  contarFiltroPersonas, filtroPersonasDe, fusionarAsignaciones, leerRecientes, moverActivo, nivelDeProbabilidad,
  normalizarBusqueda, pasaFiltroPersonas, registrarReciente, resumenFiltroPersonas, textoPersonas,
} from '../../frontend/src/features/wallet/etiquetas/etiquetas-logica';
import {
  anexarTanda, contarAntiguos, decisionDeTecla, escribiendoEnCampo, estadoDeBandeja, hayMasTarjetas, mensajeDeFallo,
  MENSAJE_MIGRACION_PENDIENTE, ordenarItems, quitarItem, textoPendientes,
} from '../../frontend/src/features/wallet/etiquetas/bandeja-logica';
import { ESQUEMA_REGISTROS, contarFiltrosAvanzados, filtrarRegistros, parsearIds } from '../../frontend/src/features/wallet/registros/registros-filtros';
import { escribirFiltros, leerFiltros } from '../../frontend/src/lib/filtros-url';
import { construirIndiceBusqueda } from '../../frontend/src/features/wallet/registros/registros-busqueda';
import type { AsignacionMovimiento, EntidadWallet, ItemColaSinIdentificar, SugerenciaEntidad } from '../../shared/types/entidades-wallet';
import type { Movimiento } from '../../shared/types/index.js';

const ent = (id: string, nombre: string, extra: Partial<EntidadWallet> = {}): EntidadWallet => ({
  id, nombre, clase: 'persona', roles: [], color: null, activo: true, origen: 'sistema', sinFicha: true, ...extra,
});
const ENTIDADES = [ent('e-onix', 'Ónix Ejemplo'), ent('e-ie', 'Industrias Eléctricas'), ent('e-ana', 'Ana'), ent('e-arch', 'Archivada', { activo: false }), ent('e-zna', 'ZED Gris')];

const asig = (mov: string, rol: 'principal' | 'secundaria', id: string | null, nombre: string | null, extra: Partial<AsignacionMovimiento> = {}): AsignacionMovimiento => ({
  movimientoId: mov, rol, entidadId: id, entidadNombre: nombre, color: null, estado: 'confirmada', fuente: 'manual', puntaje: null, ...extra,
});
const sug = (id: string | null, nombre: string, puntaje: number, motivo = 'm'): SugerenciaEntidad => ({ entidadId: id, nombre, puntaje, motivo });

describe('normalizarBusqueda', () => {
  it('quita tildes y mayúsculas', () => {
    expect(normalizarBusqueda('  ÓNIX Ejemplo ')).toBe('onix ejemplo');
    expect(normalizarBusqueda('Briceño')).toBe('briceno');
  });
});

describe('secciones del selector (sin texto libre)', () => {
  const base = { entidades: ENTIDADES, sugeridasIds: [] as string[], recientesIds: [] as string[], busqueda: '' };
  it('sin nada especial: todas las activas por nombre; las archivadas no se ofrecen', () => {
    const s = armarSecciones(base);
    expect(s.todas.map(x => x.id)).toEqual(['e-ana', 'e-ie', 'e-onix', 'e-zna']);
    expect(s.sugeridas).toEqual([]);
  });
  it('la sugerida va primero, luego recientes, y ninguna se repite abajo', () => {
    const s = armarSecciones({ ...base, sugeridasIds: ['e-ie', 'e-arch'], recientesIds: ['e-ie', 'e-zna', 'inexistente'] });
    expect(s.sugeridas.map(x => x.id)).toEqual(['e-ie']);
    expect(s.recientes.map(x => x.id)).toEqual(['e-zna']);
    expect(s.todas.map(x => x.id)).toEqual(['e-ana', 'e-onix']);
  });
  it('con búsqueda: una sola lista, sin tildes, y sin sugeridas ni recientes', () => {
    const s = armarSecciones({ ...base, sugeridasIds: ['e-ie'], recientesIds: ['e-zna'], busqueda: 'onix' });
    expect(s).toEqual({ sugeridas: [], recientes: [], todas: [ENTIDADES[0]] });
    expect(armarSecciones({ ...base, busqueda: 'zzz' }).todas).toEqual([]);
  });
  it('excluye lo indicado (la principal al elegir la segunda persona)', () => {
    const s = armarSecciones({ ...base, excluirIds: ['e-ana'], sugeridasIds: ['e-ana'] });
    expect([...s.sugeridas, ...s.todas].some(x => x.id === 'e-ana')).toBe(false);
  });
  it('recortes: 3 sugeridas y 6 recientes como máximo', () => {
    const muchas = Array.from({ length: 12 }, (_, i) => ent(`x${i}`, `Persona ${i}`));
    const ids = muchas.map(x => x.id);
    const s = armarSecciones({ entidades: muchas, sugeridasIds: ids, recientesIds: ids, busqueda: '' });
    expect(s.sugeridas).toHaveLength(3);
    expect(s.recientes).toHaveLength(6);
    expect(s.todas).toHaveLength(3);
  });
});

describe('recientes por usuario', () => {
  it('el último elegido va primero, sin repetidos y con tope', () => {
    expect(registrarReciente(['a', 'b', 'c'], 'c')).toEqual(['c', 'a', 'b']);
    expect(registrarReciente(['a', 'b'], 'z', 2)).toEqual(['z', 'a']);
  });
  it('no muta la lista original', () => {
    const original = ['a', 'b'];
    registrarReciente(original, 'b');
    expect(original).toEqual(['a', 'b']);
  });
  it('lee lo guardado sin fiarse: basura, vacíos y no-listas se descartan', () => {
    expect(leerRecientes(null)).toEqual([]);
    expect(leerRecientes('no es json')).toEqual([]);
    expect(leerRecientes('{"a":1}')).toEqual([]);
    expect(leerRecientes('["a",1,null,"","a","b"]')).toEqual(['a', 'b']);
    expect(leerRecientes(JSON.stringify(Array.from({ length: 20 }, (_, i) => `i${i}`)))).toHaveLength(6);
  });
  it('la clave es por usuario (nadie ve los recientes de otro)', () => {
    expect(claveRecientes('u1')).not.toBe(claveRecientes('u2'));
  });
});

describe('teclado del selector', () => {
  it('se mueve sin salirse de la lista y arranca en un extremo', () => {
    expect(moverActivo(-1, 1, 3)).toBe(0);
    expect(moverActivo(-1, -1, 3)).toBe(2);
    expect(moverActivo(2, 1, 3)).toBe(2);
    expect(moverActivo(0, -1, 3)).toBe(0);
    expect(moverActivo(1, 1, 3)).toBe(2);
    expect(moverActivo(0, 1, 0)).toBe(-1);
  });
});

describe('agrupación de sugerencias', () => {
  it('une repetidos (mayor puntaje, motivos juntos), ordena y recorta a 3', () => {
    const r = agruparSugerencias([
      sug('a', 'A', 0.5, 'por la nota'), sug('b', 'B', 0.8, 'por proveedor'), sug('a', 'A', 0.7, 'por categoría'),
      sug('c', 'C', 0.4), sug('d', 'D', 0.3),
    ]);
    expect(r.personas.map(s => s.entidadId)).toEqual(['b', 'a', 'c']);
    expect(r.personas[1]).toMatchObject({ puntaje: 0.7, motivo: 'por la nota; por categoría' });
    expect(r.sugiereNoAplica).toBe(false);
  });
  it('"No aplica" no ocupa lugar de persona y se avisa aparte', () => {
    const r = agruparSugerencias([sug(null, 'No aplica', 0.9), sug('a', 'A', 0.6)]);
    expect(r.personas.map(s => s.entidadId)).toEqual(['a']);
    expect(r.sugiereNoAplica).toBe(true);
  });
  it('vacío no falla', () => {
    expect(agruparSugerencias([])).toEqual({ personas: [], sugiereNoAplica: false });
  });
  it('niveles de probabilidad', () => {
    expect(nivelDeProbabilidad(0.95)).toBe('muy_probable');
    expect(nivelDeProbabilidad(0.9)).toBe('muy_probable');
    expect(nivelDeProbabilidad(0.75)).toBe('probable');
    expect(nivelDeProbabilidad(0.2)).toBe('posible');
  });
});

describe('asignaciones por movimiento y chips', () => {
  const lista = [
    asig('m1', 'principal', 'e-onix', 'Ónix', { color: '#112233', estado: 'automatica', puntaje: 0.95 }),
    asig('m1', 'secundaria', 'e-ie', 'IE'),
    asig('m2', 'principal', null, null, { estado: 'no_aplica' }),
  ];
  it('agrupa principal y secundaria por movimiento', () => {
    const m = agruparAsignaciones(lista);
    expect(m.get('m1')?.principal?.entidadId).toBe('e-onix');
    expect(m.get('m1')?.secundaria?.entidadId).toBe('e-ie');
    expect(m.get('m2')?.principal?.estado).toBe('no_aplica');
  });
  it('fusionar no muta la base y lo nuevo de un movimiento reemplaza lo anterior', () => {
    const base = agruparAsignaciones(lista);
    const nuevo = fusionarAsignaciones(base, [asig('m1', 'principal', 'e-ana', 'Ana')]);
    expect(nuevo.get('m1')).toEqual({ principal: expect.objectContaining({ entidadId: 'e-ana' }) });
    expect(base.get('m1')?.principal?.entidadId).toBe('e-onix');
    expect(nuevo.get('m2')).toBeDefined();
  });
  it('chips: principal con su color y origen; secundaria tenue; máximo 2', () => {
    const { chips, sinIdentificar } = chipsDeMovimiento(agruparAsignaciones(lista).get('m1'), { conocido: true, anulado: false });
    expect(sinIdentificar).toBe(false);
    expect(chips).toHaveLength(2);
    expect(chips[0]).toMatchObject({ texto: 'Ónix', color: '#112233', origen: 'automatica', secundaria: false });
    expect(chips[0].descripcion).toContain('puesta por el sistema');
    expect(chips[1]).toMatchObject({ texto: 'IE', secundaria: true });
  });
  it('"No aplica" no muestra chip ni se considera sin identificar', () => {
    const r = chipsDeMovimiento(agruparAsignaciones(lista).get('m2'), { conocido: true, anulado: false });
    expect(r).toEqual({ chips: [], sinIdentificar: false });
  });
  it('sin asignación: "Sin identificar" solo si ya se cargó y no está anulado', () => {
    expect(chipsDeMovimiento(undefined, { conocido: true, anulado: false }).sinIdentificar).toBe(true);
    expect(chipsDeMovimiento(undefined, { conocido: false, anulado: false }).sinIdentificar).toBe(false);
    expect(chipsDeMovimiento(undefined, { conocido: true, anulado: true }).sinIdentificar).toBe(false);
  });
  it('una asignación sin nombre visible (se ocultó) no inventa un chip', () => {
    const par = agruparAsignaciones([asig('m3', 'principal', 'e-x', null)]).get('m3');
    expect(chipsDeMovimiento(par, { conocido: true, anulado: false }).chips).toEqual([]);
  });
  it('texto buscable: nombres de principal y secundaria', () => {
    expect(textoPersonas(agruparAsignaciones(lista).get('m1'))).toBe('Ónix IE');
    expect(textoPersonas(undefined)).toBe('');
    expect(textoPersonas(agruparAsignaciones(lista).get('m2'))).toBe('');
  });
});

describe('lectura vigente (nunca "Sin identificar" con datos viejos)', () => {
  const vacia = { mapa: new Map(), completo: false, disponible: false, clave: '', version: undefined as unknown };
  const vieja = { mapa: agruparAsignaciones([asig('x', 'principal', 'e-ana', 'Ana')]), completo: true, disponible: true, clave: 'nov|a', version: 1 as unknown };
  it('la misma consulta y versión conserva lo leído', () => {
    expect(lecturaVigente(vieja, 'nov|a', 1, vacia)).toBe(vieja);
  });
  it('cambiar período, cuentas o recargar la lista descarta todo: mapa vacío y completo false', () => {
    for (const [clave, version] of [['dic|a', 1], ['nov|b', 1], ['nov|a', 2]] as const) {
      const r = lecturaVigente(vieja, clave, version, vacia);
      expect(r.completo).toBe(false);
      expect(r.mapa.size).toBe(0);
    }
  });
  it('con una lectura descartada ni la fila ni el filtro afirman "Sin identificar"', () => {
    const r = lecturaVigente(vieja, 'dic|a', 1, vacia);
    expect(chipsDeMovimiento(r.mapa.get('x'), { conocido: ausenciaConocida('egreso', r.completo), anulado: false }).sinIdentificar).toBe(false);
    expect(pasaFiltroPersonas(r.mapa.get('x'), filtroPersonasDe(['sin']), ausenciaConocida('egreso', r.completo))).toBe(false);
  });
});

describe('aviso interno de asignaciones', () => {
  const original = (globalThis as { window?: unknown }).window;
  afterEach(() => { (globalThis as { window?: unknown }).window = original; });
  it('sin ventana (servidor) no falla', () => {
    (globalThis as { window?: unknown }).window = undefined;
    expect(() => avisarAsignaciones([asig('m', 'principal', 'e', 'E')])).not.toThrow();
    expect(escucharAsignaciones(() => undefined)()).toBeUndefined();
  });
  it('quien escucha recibe lo asignado y deja de recibir al cancelar; lista vacía no avisa', () => {
    (globalThis as { window?: unknown }).window = new EventTarget();
    const recibido: string[] = [];
    const cancelar = escucharAsignaciones(a => recibido.push(...a.map(x => x.movimientoId)));
    avisarAsignaciones([asig('m1', 'principal', 'e', 'E')]);
    avisarAsignaciones([]);
    cancelar();
    avisarAsignaciones([asig('m2', 'principal', 'e', 'E')]);
    expect(recibido).toEqual(['m1']);
  });
});

describe('ausencia de persona', () => {
  it('solo se afirma con el rango completo y fuera de las transferencias', () => {
    expect(ausenciaConocida('egreso', true)).toBe(true);
    expect(ausenciaConocida('egreso', false)).toBe(false);
    expect(ausenciaConocida('transferencia', true)).toBe(false);
  });
});

describe('filtro "Personas"', () => {
  const m = agruparAsignaciones([
    asig('p', 'principal', 'e-onix', 'Ónix'),
    asig('s', 'principal', 'e-ana', 'Ana'), asig('s', 'secundaria', 'e-onix', 'Ónix'),
    asig('n', 'principal', null, null, { estado: 'no_aplica' }),
  ]);
  const pasan = (valores: string[], conocido = true) =>
    ['p', 's', 'n', 'libre'].filter(id => pasaFiltroPersonas(m.get(id), filtroPersonasDe(valores), conocido));
  it('sin filtro pasa todo', () => { expect(pasan([])).toEqual(['p', 's', 'n', 'libre']); });
  it('por persona: encuentra la principal y la secundaria', () => { expect(pasan(['e-onix'])).toEqual(['p', 's']); });
  it('varias personas: unión', () => { expect(pasan(['e-ana', 'e-onix'])).toEqual(['p', 's']); });
  it('"sin identificar" y "no aplica" son opciones aparte', () => {
    expect(pasan(['sin'])).toEqual(['libre']);
    expect(pasan(['noaplica'])).toEqual(['n']);
    expect(pasan(['sin', 'e-ana'])).toEqual(['s', 'libre']);
  });
  it('"sin identificar" no afirma nada si las asignaciones no están cargadas', () => {
    expect(pasan(['sin'], false)).toEqual([]);
  });
  it('contador, resumen y alternar sin mutar', () => {
    expect(contarFiltroPersonas([])).toBe(0);
    expect(contarFiltroPersonas(['e-ana', 'sin'])).toBe(1);
    const nombres = new Map([['e-ana', 'Ana']]);
    expect(resumenFiltroPersonas([], nombres)).toBe('Todas');
    expect(resumenFiltroPersonas(['e-ana'], nombres)).toBe('Ana');
    expect(resumenFiltroPersonas(['e-ana', 'sin', 'noaplica'], nombres)).toBe('Ana +2');
    const original = ['a'];
    expect(alternarValorPersonas(original, 'b')).toEqual(['a', 'b']);
    expect(alternarValorPersonas(original, 'a')).toEqual([]);
    expect(original).toEqual(['a']);
  });
});

describe('integración con la lista de Registros (clásica intacta)', () => {
  const mov = (id: string, extra: Partial<Movimiento> = {}): Movimiento => ({
    id, tipo: 'egreso', monto: 10, moneda: 'USD', descripcion: '', bancaOrigenId: 'a', bancaDestinoId: null,
    fecha: '2026-11-11', referencia: '', registradoPor: 'u', proveedorId: null, clienteId: null, montoUsd: null,
    montoDestino: null, creadoEn: '2026-11-11T10:00:00Z', subtipo: null, numero: null, numeroSistema: null, grupoId: null,
    comprobantes: [], anulado: false, anuladoMotivo: null, anuladoEn: null, anuladoPor: null, ...extra,
  });
  const movs = [mov('p'), mov('s'), mov('n'), mov('libre')];
  const BASE = { q: '', desde: '2026-11-01', hasta: '2026-11-30', cuentas: [], incluirAnulados: true, categorias: [] };
  const asignaciones = agruparAsignaciones([asig('p', 'principal', 'e-onix', 'Ónix'), asig('s', 'secundaria', 'e-onix', 'Ónix')]);

  it('sin el filtro nuevo el resultado es el de siempre', () => {
    expect(filtrarRegistros(movs, BASE).map(x => x.id)).toEqual(['p', 's', 'n', 'libre']);
  });
  it('con el predicado de personas solo quedan los que coinciden', () => {
    const f = filtroPersonasDe(['e-onix']);
    const r = filtrarRegistros(movs, { ...BASE, personas: m => pasaFiltroPersonas(asignaciones.get(m.id), f, true) });
    expect(r.map(x => x.id)).toEqual(['p', 's']);
  });
  it('se combina con los demás filtros (y)', () => {
    const f = filtroPersonasDe(['e-onix']);
    const r = filtrarRegistros([mov('p'), mov('s', { tipo: 'ingreso' })], { ...BASE, tipo: 'egreso', personas: m => pasaFiltroPersonas(asignaciones.get(m.id), f, true) });
    expect(r.map(x => x.id)).toEqual(['p']);
  });
  it('la búsqueda por nombre de persona ignora acentos y mayúsculas', () => {
    const indice = construirIndiceBusqueda(movs, new Map(), new Map(), false, m => textoPersonas(asignaciones.get(m.id)));
    const textoExtra = (m: Movimiento) => indice.get(m.id) ?? '';
    expect(filtrarRegistros(movs, { ...BASE, q: 'ONIX', textoExtra }).map(x => x.id)).toEqual(['p', 's']);
    expect(filtrarRegistros(movs, { ...BASE, q: 'ónix', textoExtra }).map(x => x.id)).toEqual(['p', 's']);
  });
});

describe('filtro "Personas" en la URL de Registros', () => {
  it('viaja en el parámetro `personas`, cuenta como UN filtro avanzado y se ignora si no hay valor', () => {
    const params = escribirFiltros(new URLSearchParams(), ESQUEMA_REGISTROS, { personas: 'e1,sin' });
    expect(params.get('personas')).toBe('e1,sin');
    const leido = leerFiltros(params, ESQUEMA_REGISTROS);
    expect(parsearIds(leido.personas as string)).toEqual(['e1', 'sin']);
    expect(contarFiltrosAvanzados(leido)).toBe(1);
    expect(contarFiltrosAvanzados({})).toBe(0);
  });
});

describe('bandeja "Sin identificar"', () => {
  const item = (id: string, monto: number, creadoEn = '2026-11-18T00:00:00Z'): ItemColaSinIdentificar => ({
    movimiento: { id, tipo: 'egreso', monto, moneda: 'USD', descripcion: '', fecha: '2026-11-18', categoriaId: null, bancaOrigenId: 'b', bancaDestinoId: null },
    motivo: 'sin_senal', estado: 'pendiente', sugerencias: [], creadoEn,
  });
  it('estados: cargando, error, vacío y lista', () => {
    expect(estadoDeBandeja({ cargando: true, error: null, items: [] })).toBe('cargando');
    expect(estadoDeBandeja({ cargando: false, error: 'x', items: [] })).toBe('error');
    expect(estadoDeBandeja({ cargando: false, error: null, items: [] })).toBe('vacio');
    expect(estadoDeBandeja({ cargando: false, error: null, items: [item('a', 1)] })).toBe('lista');
    // un error al pedir más tandas no esconde lo ya cargado
    expect(estadoDeBandeja({ cargando: false, error: 'x', items: [item('a', 1)] })).toBe('lista');
    expect(estadoDeBandeja({ cargando: true, error: null, items: [item('a', 1)] })).toBe('lista');
  });
  it('quitar una tarjeta y anexar tandas sin repetir ni mutar', () => {
    const a = [item('a', 1), item('b', 2)];
    expect(quitarItem(a, 'a').map(i => i.movimiento.id)).toEqual(['b']);
    expect(anexarTanda(a, [item('b', 2), item('c', 3)]).map(i => i.movimiento.id)).toEqual(['a', 'b', 'c']);
    expect(a).toHaveLength(2);
  });
  it('orden por monto absoluto o el del servidor', () => {
    const a = [item('a', -5), item('b', 20), item('c', -50)];
    expect(ordenarItems(a, 'monto').map(i => i.movimiento.id)).toEqual(['c', 'b', 'a']);
    expect(ordenarItems(a, 'reciente').map(i => i.movimiento.id)).toEqual(['a', 'b', 'c']);
    expect(a.map(i => i.movimiento.id)).toEqual(['a', 'b', 'c']);
  });
  it('hay más tarjetas mientras lo cargado no llegue al total', () => {
    expect(hayMasTarjetas(10, 25)).toBe(true);
    expect(hayMasTarjetas(25, 25)).toBe(false);
  });
  it('atajos: 1-3 eligen la sugerencia (por probabilidad), N es No aplica, el resto nada', () => {
    const s = [sug('b', 'B', 0.5), sug('a', 'A', 0.9), sug(null, 'No aplica', 0.4)];
    expect(decisionDeTecla('1', s)).toEqual({ tipo: 'persona', entidadId: 'a', nombre: 'A' });
    expect(decisionDeTecla('2', s)).toEqual({ tipo: 'persona', entidadId: 'b', nombre: 'B' });
    expect(decisionDeTecla('3', s)).toBeNull();
    expect(decisionDeTecla('n', s)).toEqual({ tipo: 'no_aplica' });
    expect(decisionDeTecla('N', [])).toEqual({ tipo: 'no_aplica' });
    expect(decisionDeTecla('x', s)).toBeNull();
    expect(decisionDeTecla('1', s, true)).toBeNull();
    expect(decisionDeTecla('12', s)).toBeNull();
  });
  it('los atajos no se disparan al escribir en un campo', () => {
    expect(escribiendoEnCampo('INPUT', false)).toBe(true);
    expect(escribiendoEnCampo('div', true)).toBe(true);
    expect(escribiendoEnCampo('BUTTON', false)).toBe(false);
    expect(escribiendoEnCampo(undefined, false)).toBe(false);
  });
  it('textos y pendientes con más de 24 h', () => {
    expect(textoPendientes(0)).toBe('Todo identificado');
    expect(textoPendientes(1)).toBe('1 movimiento sin persona');
    expect(textoPendientes(12)).toBe('12 movimientos sin persona');
    const ahora = Date.parse('2026-11-20T12:00:00Z');
    expect(contarAntiguos([item('a', 1, '2026-11-18T00:00:00Z'), item('b', 1, '2026-11-20T10:00:00Z'), item('c', 1, 'no-fecha')], ahora)).toBe(1);
  });
  it('mensajes de fallo claros, sin filtrar detalles internos', () => {
    expect(mensajeDeFallo(503, 'x')).toBe(MENSAJE_MIGRACION_PENDIENTE);
    expect(mensajeDeFallo(403, 'x')).toContain('permiso');
    expect(mensajeDeFallo(404, 'x')).toContain('ya no está disponible');
    expect(mensajeDeFallo(500, 'detalle interno de tabla')).not.toContain('tabla');
    expect(mensajeDeFallo(undefined, 'Sin conexión')).not.toContain('Sin conexión');
    expect(mensajeDeFallo(409, 'La segunda persona no es válida.')).toBe('La segunda persona no es válida.');
  });
});
