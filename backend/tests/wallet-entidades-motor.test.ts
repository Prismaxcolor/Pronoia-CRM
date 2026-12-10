import { describe, it, expect } from 'vitest';
import {
  construirCatalogo, proponerEntidades, puntajeDeRegla, reglaEsUsable, confianzaDeRegla, reglaEstaPromovida,
  estadoDeAsignacionAutomatica, UMBRAL_ALTA, UMBRAL_MEDIA, PUNTAJES, CONFIRMACIONES_PARA_AUTO,
  type EntidadMotor, type MovimientoMotor, type ReglaMotor, type FichasEntidad,
} from '../src/utils/entidades-motor.js';
import { normalizarTexto, huellaDeNota, derivarAliases, detectarNombresNoReconocidos, tokensDe } from '../src/utils/entidades-texto.js';

const SIN_FICHAS: FichasEntidad = { proveedorIds: [], clienteIds: [], cambistaIds: [], trabajadorIds: [], vehiculoIds: [] };
const ent = (id: string, nombre: string, fichas: Partial<FichasEntidad> = {}, activo = true): EntidadMotor => ({
  id, nombre, activo, fichas: { ...SIN_FICHAS, ...fichas },
});

const OLGA = ent('e-olga', 'OLGA ELENA RAMOS TORRES', { trabajadorIds: ['t-olga'] });
const IE = ent('e-ie', 'INSTITUTO ELECTRICO', { proveedorIds: ['p-ie'] });
const PACIFIC = ent('e-pm', 'ATLAS METALES', { clienteIds: ['c-pm'] });
const GIGI_PCB = ent('e-g1', 'PCB GIGI CORTES', { proveedorIds: ['p-g1'] });
const GIGI_NF = ent('e-g2', 'NF GIGI CORTES', { proveedorIds: ['p-g2'] });
const CAMION_GRIS = ent('e-zg', 'CAMION GRIS', { vehiculoIds: ['v-zg'] });
const CAMION_ROJA = ent('e-zr', 'CAMION ROJO', { vehiculoIds: ['v-zr'] });
const JULIAN_G = ent('e-jg', 'JULIAN GARRIDO', { clienteIds: ['c-jg'] });
const JULIAN_M = ent('e-jm', 'JULIAN MORENO (CHUCHO)', { proveedorIds: ['p-jm'] });
const OLIVO = ent('e-ol', 'JOSE OLIVO', { proveedorIds: ['p-ol'] });
const DANTE = ent('e-di', 'DANTE GOMEZ', { cambistaIds: ['cam-di'] });
const FRIKI = ent('e-fr', 'ELISA CARDENAS (FRIKI)', { proveedorIds: ['p-fr'] });
const ARCHIVADA = ent('e-ar', 'MARIA ARCHIVADA', {}, false);
const TODAS = [OLGA, IE, PACIFIC, GIGI_PCB, GIGI_NF, CAMION_GRIS, CAMION_ROJA, JULIAN_G, JULIAN_M, OLIVO, DANTE, FRIKI, ARCHIVADA];

const regla = (p: Partial<ReglaMotor>): ReglaMotor => ({
  id: 'r1', tipo: 'categoria', patronNorm: '', bancaId: null, categoriaId: null, entidadId: null, accion: 'asignar',
  aciertos: 0, desaciertos: 0, origen: 'aprendida', activa: true, ...p,
});

const mov = (p: Partial<MovimientoMotor> = {}): MovimientoMotor => ({
  tipo: 'egreso', descripcion: '', categoriaId: null, bancaOrigenId: 'b1', bancaDestinoId: null,
  proveedorId: null, clienteId: null, mesaCambistaId: null, ...p,
});

const DOS = ['u1', 'u2'];
const catalogo = (reglas: ReglaMotor[] = []) => construirCatalogo(TODAS, reglas);

describe('normalización de texto', () => {
  it('quita acentos, eñes y mayúsculas', () => {
    expect(normalizarTexto('Peña  María')).toBe('PENA MARIA');
  });
  it('une siglas con punto: P.S, P. S y P S dan PS', () => {
    expect(normalizarTexto('caja P.S')).toBe('CAJA PS');
    expect(normalizarTexto('caja P. S')).toBe('CAJA PS');
    expect(normalizarTexto('caja P S')).toBe('CAJA PS');
  });
  it('vacío, null y solo símbolos dan cadena vacía', () => {
    expect(normalizarTexto(null)).toBe('');
    expect(normalizarTexto(undefined)).toBe('');
    expect(normalizarTexto('  --- ')).toBe('');
  });
  it('acota textos enormes', () => {
    expect(normalizarTexto('a'.repeat(5000)).length).toBeLessThanOrEqual(500);
  });
  it('la huella quita palabras con números', () => {
    expect(huellaDeNota('Gasolina CAMION gris 25 lts FAC-123')).toBe('GASOLINA CAMION GRIS LTS FAC');
  });
});

describe('aliases derivados del nombre', () => {
  it('genera nombre completo, nombres sueltos, apodo e iniciales', () => {
    const a = derivarAliases('INSTITUTO ELECTRICO').map(x => `${x.clase}:${x.tokens.join(' ')}`);
    expect(a).toContain('completo:INSTITUTO ELECTRICO');
    expect(a).toContain('sigla:IE');
    const b = derivarAliases('JULIAN MORENO (CHUCHO)').map(x => `${x.clase}:${x.tokens.join(' ')}`);
    expect(b).toContain('palabra:CHUCHO');
    expect(b).toContain('completo:JULIAN MORENO');
  });
  it('un apodo de varias palabras no cuenta como nombre completo (puede ser un lugar)', () => {
    const a = derivarAliases('JORGE LARA (PUNTO LIMON)').find(x => x.tokens.join(' ') === 'PUNTO LIMON');
    expect(a?.clase).toBe('palabra');
  });
  it('no deriva como sigla una palabra común (DAVID ESTRADA no es "DE")', () => {
    const a = derivarAliases('DAVID ESTRADA').map(x => x.tokens.join(' '));
    expect(a).not.toContain('DE');
    const p = proponerEntidades(mov({ descripcion: 'pago de gasolina de la camioneta' }), construirCatalogo([ent('e-de', 'DAVID ESTRADA')], []));
    expect(p.principal).toBeNull();
  });
  it('no deriva palabras sueltas vacías ni de menos de 4 letras', () => {
    const a = derivarAliases('TRES MUNDOS CORP').map(x => x.tokens.join(' '));
    expect(a).not.toContain('TRES');
    expect(a).not.toContain('CORP');
    expect(a).toContain('MUNDOS');
  });
});

describe('señales estructurales', () => {
  it('proveedor_id asigna solo con puntaje 1 y fuente estructural', () => {
    const p = proponerEntidades(mov({ proveedorId: 'p-ie' }), catalogo());
    expect(p.decision).toBe('asignar');
    expect(p.principal).toMatchObject({ entidadId: 'e-ie', puntaje: 1, fuente: 'estructural' });
  });
  it('cliente, cambista de mesa y trabajador de nómina también', () => {
    expect(proponerEntidades(mov({ clienteId: 'c-pm' }), catalogo()).principal?.entidadId).toBe('e-pm');
    expect(proponerEntidades(mov({ mesaCambistaId: 'cam-di', tipo: 'transferencia', bancaDestinoId: 'b2' }), catalogo()).principal?.entidadId).toBe('e-di');
    expect(proponerEntidades(mov({ trabajadorId: 't-olga' }), catalogo()).principal?.entidadId).toBe('e-olga');
  });
  it('una ficha sin entidad en el catálogo no da señal', () => {
    const p = proponerEntidades(mov({ proveedorId: 'p-desconocido', descripcion: 'compra varias' }), catalogo());
    expect(p.decision).toBe('preguntar');
    expect(p.motivoCola).toBe('sin_senal');
  });
  it('la comisión hereda la asignación del padre (confirmada = 1)', () => {
    const p = proponerEntidades(
      mov({ comisionDeId: 'm-padre', asignacionPadre: { entidadId: 'e-ie', estado: 'confirmada', puntaje: null } }), catalogo(),
    );
    expect(p.decision).toBe('asignar');
    expect(p.principal).toMatchObject({ entidadId: 'e-ie', puntaje: 1 });
  });
  it('la comisión hereda "No aplica" del padre', () => {
    const p = proponerEntidades(
      mov({ comisionDeId: 'm-padre', asignacionPadre: { entidadId: null, estado: 'no_aplica', puntaje: null, fuente: 'manual' } }), catalogo(),
    );
    expect(p.principal?.entidadId).toBeNull();
    expect(estadoDeAsignacionAutomatica(p.principal!)).toBe('no_aplica');
  });
  it('una comisión sin señal propia espera a su padre (no llena la cola)', () => {
    const p = proponerEntidades(mov({ comisionDeId: 'm-padre', descripcion: 'comision bancaria' }), catalogo());
    expect(p).toMatchObject({ decision: 'omitir', motivoOmision: 'padre_sin_asignar' });
  });
  it('una comisión con señal propia en la nota no espera al padre', () => {
    const p = proponerEntidades(mov({ comisionDeId: 'm-padre', descripcion: 'comision de Atlas Metales' }), catalogo());
    expect(p.decision).toBe('asignar');
  });
  it('un padre importado (sin visto bueno) no se hereda', () => {
    const p = proponerEntidades(
      mov({ comisionDeId: 'm-padre', asignacionPadre: { entidadId: 'e-ie', estado: 'importada', puntaje: null } }), catalogo(),
    );
    expect(p.decision).toBe('preguntar');
    expect(p.principal).toBeNull();
  });
});

describe('traslados y cuentas con dueño', () => {
  it('un traslado entre cuentas propias sin mesa es "No aplica" con 0,95', () => {
    const p = proponerEntidades(mov({ tipo: 'transferencia', bancaDestinoId: 'b2', descripcion: 'pase a caja' }), catalogo());
    expect(p.decision).toBe('asignar');
    expect(p.principal).toMatchObject({ entidadId: null, fuente: 'traslado', puntaje: PUNTAJES.traslado });
  });
  it('un traslado hacia la cuenta de un tercero se asigna a su dueño, no a "No aplica"', () => {
    const p = proponerEntidades(mov({ tipo: 'transferencia', bancaDestinoId: 'b2', duenoDestinoEntidadId: 'e-jg' }), catalogo());
    expect(p.principal?.entidadId).toBe('e-jg');
  });
  it('transferencia con mesa: principal el cambista y secundaria el dueño de la cuenta destino', () => {
    const p = proponerEntidades(
      mov({ tipo: 'transferencia', bancaDestinoId: 'b2', mesaCambistaId: 'cam-di', duenoDestinoEntidadId: 'e-jg' }), catalogo(),
    );
    expect(p.principal?.entidadId).toBe('e-di');
    expect(p.secundaria?.entidadId).toBe('e-jg');
  });
});

describe('texto de la nota', () => {
  it('nombre completo da alta confianza y asigna sola', () => {
    const p = proponerEntidades(mov({ descripcion: 'Prestamo a Olga Ramos por emergencia' }), catalogo());
    expect(p.decision).toBe('asignar');
    expect(p.principal).toMatchObject({ entidadId: 'e-olga', fuente: 'alias' });
    expect(p.principal!.puntaje).toBeGreaterThanOrEqual(UMBRAL_ALTA);
  });
  it('nombre parcial pero con dos palabras del nombre cuenta como completo', () => {
    const p = proponerEntidades(mov({ descripcion: 'vale socio Olga Torres' }), catalogo());
    expect(p.decision).toBe('asignar');
    expect(p.principal?.entidadId).toBe('e-olga');
  });
  it('una sola palabra única es confianza media: sugiere y va a la cola', () => {
    const p = proponerEntidades(mov({ descripcion: 'gasolina para Olga' }), catalogo());
    expect(p.decision).toBe('sugerir');
    expect(p.motivoCola).toBe('confianza_media');
    expect(p.principal?.entidadId).toBe('e-olga');
    expect(p.principal!.puntaje).toBeGreaterThanOrEqual(UMBRAL_MEDIA);
    expect(p.principal!.puntaje).toBeLessThan(UMBRAL_ALTA);
  });
  it('un apodo se reconoce (FRIKI)', () => {
    const p = proponerEntidades(mov({ descripcion: 'pago a friki' }), catalogo());
    expect(p.principal?.entidadId).toBe('e-fr');
  });
  it('la sigla IE es media (0,70)', () => {
    const p = proponerEntidades(mov({ descripcion: 'almuerzo viaje IE' }), catalogo());
    expect(p.decision).toBe('sugerir');
    expect(p.principal).toMatchObject({ entidadId: 'e-ie', puntaje: PUNTAJES.textoSigla });
  });
  it('coincide por palabra completa, no por subcadena (OLIVOS no es OLIVO)', () => {
    const p = proponerEntidades(mov({ descripcion: 'compra en los olivos' }), catalogo());
    expect(p.principal).toBeNull();
    expect(p.candidatos).toEqual([]);
  });
  it('sin acentos ni mayúsculas', () => {
    const p = proponerEntidades(mov({ descripcion: 'PRÉSTAMO A ÓLGA RAMÓS' }), catalogo());
    expect(p.principal?.entidadId).toBe('e-olga');
  });
  it('nota vacía o null no da señal', () => {
    expect(proponerEntidades(mov({ descripcion: '' }), catalogo()).motivoCola).toBe('sin_senal');
    expect(proponerEntidades(mov({ descripcion: null }), catalogo()).motivoCola).toBe('sin_senal');
  });
  it('los números de la nota no confunden', () => {
    const p = proponerEntidades(mov({ descripcion: 'FAC 1234 pago a Atlas Metales 500' }), catalogo());
    expect(p.principal?.entidadId).toBe('e-pm');
  });
  it('una entidad archivada no se asigna', () => {
    const p = proponerEntidades(mov({ descripcion: 'pago a maria archivada' }), catalogo());
    expect(p.principal).toBeNull();
  });
  it('el beneficiario, si llega, vale 0,90', () => {
    const p = proponerEntidades(mov({ descripcion: 'pago', beneficiario: 'Olga' }), catalogo());
    expect(p.principal).toMatchObject({ entidadId: 'e-olga', puntaje: PUNTAJES.beneficiario });
    expect(p.decision).toBe('asignar');
  });
});

describe('ambigüedad', () => {
  it('GIGI con dos fichas pregunta con las dos opciones', () => {
    const p = proponerEntidades(mov({ descripcion: 'apoyo para gandola de Gigi' }), catalogo());
    expect(p.decision).toBe('preguntar');
    expect(p.motivoCola).toBe('ambigua');
    expect(p.principal).toBeNull();
    expect(p.candidatos.map(c => c.entidadId).sort()).toEqual(['e-g1', 'e-g2']);
  });
  it('si la nota dice el nombre completo de uno, el otro "Jesús" ya no estorba', () => {
    const p = proponerEntidades(mov({ descripcion: 'cobro a Julian Garrido' }), catalogo());
    expect(p.decision).toBe('asignar');
    expect(p.principal?.entidadId).toBe('e-jg');
  });
  it('un nombre de pila repetido sin apellido es ambiguo', () => {
    const p = proponerEntidades(mov({ descripcion: 'pago a Julian' }), catalogo());
    expect(p.motivoCola).toBe('ambigua');
    expect(p.candidatos.length).toBe(2);
  });
  it('dos personas distintas en la nota (sin ancla) pregunta', () => {
    const p = proponerEntidades(mov({ descripcion: 'propina de Olga Ramos por viaje de Atlas Metales' }), catalogo());
    expect(p.decision).toBe('preguntar');
    expect(p.motivoCola).toBe('ambigua');
  });
  it('con un ancla estructural, otra persona de alta confianza en la nota queda como secundaria', () => {
    const p = proponerEntidades(mov({ proveedorId: 'p-ie', descripcion: 'pagado por Olga Ramos' }), catalogo());
    expect(p.principal?.entidadId).toBe('e-ie');
    expect(p.secundaria?.entidadId).toBe('e-olga');
  });
  it('con un ancla, una mención de confianza media no se asigna como secundaria', () => {
    const p = proponerEntidades(mov({ proveedorId: 'p-ie', descripcion: 'para Olga' }), catalogo());
    expect(p.secundaria).toBeNull();
    expect(p.candidatos.map(c => c.entidadId)).toContain('e-olga');
  });
  it('máximo 3 candidatos', () => {
    const p = proponerEntidades(mov({ descripcion: 'olga gigi julian ie friki olivo' }), catalogo());
    expect(p.candidatos.length).toBeLessThanOrEqual(3);
  });
});

describe('reglas aprendidas', () => {
  const cat = 'cat-gasolina';
  it('una regla de categoría sembrada asigna sola con 0,90', () => {
    const r = regla({ tipo: 'categoria', categoriaId: cat, entidadId: 'e-zg', origen: 'siembra' });
    const p = proponerEntidades(mov({ categoriaId: cat, descripcion: 'compra' }), catalogo([r]));
    expect(p.decision).toBe('asignar');
    expect(p.principal).toMatchObject({ entidadId: 'e-zg', fuente: 'categoria', puntaje: PUNTAJES.categoriaSembrada });
  });
  it('categoría = vehículo y texto con otra persona: principal por categoría, secundaria por texto alto', () => {
    const r = regla({ tipo: 'categoria', categoriaId: cat, entidadId: 'e-zg', origen: 'siembra' });
    const p = proponerEntidades(mov({ categoriaId: cat, descripcion: 'gasolina Olga Ramos' }), catalogo([r]));
    expect(p.principal?.entidadId).toBe('e-zg');
    expect(p.secundaria?.entidadId).toBe('e-olga');
  });
  it('una regla aprendida con 1 confirmación solo sugiere', () => {
    const r = regla({ tipo: 'patron', patronNorm: 'COMPRA DE HIELO', entidadId: 'e-ie', aciertos: 1 });
    const p = proponerEntidades(mov({ descripcion: 'Compra de hielo 20' }), catalogo([r]));
    expect(p.decision).toBe('sugerir');
    expect(p.principal?.entidadId).toBe('e-ie');
  });
  it(`con ${CONFIRMACIONES_PARA_AUTO} confirmaciones actúa sola`, () => {
    const r = regla({ tipo: 'patron', patronNorm: 'COMPRA DE HIELO', entidadId: 'e-ie', aciertos: CONFIRMACIONES_PARA_AUTO, confirmadores: DOS });
    expect(reglaEstaPromovida(r)).toBe(true);
    const p = proponerEntidades(mov({ descripcion: 'compra de hielo' }), catalogo([r]));
    expect(p.decision).toBe('asignar');
    expect(p.principal?.fuente).toBe('regla');
    expect(p.principal?.reglaId).toBe('r1');
  });
  it('una regla "No aplica" aprendida asigna "No aplica" sola', () => {
    const r = regla({ tipo: 'patron', patronNorm: 'COMPRA DE HIELO', entidadId: null, accion: 'no_aplica', aciertos: 3, confirmadores: DOS });
    const p = proponerEntidades(mov({ descripcion: 'compra de hielo' }), catalogo([r]));
    expect(p.decision).toBe('asignar');
    expect(p.principal?.entidadId).toBeNull();
  });
  it('una regla desactivada o con más desaciertos que aciertos no se usa', () => {
    const off = regla({ tipo: 'patron', patronNorm: 'COMPRA DE HIELO', entidadId: 'e-ie', aciertos: 5, activa: false });
    const mala = regla({ id: 'r2', tipo: 'patron', patronNorm: 'COMPRA DE HIELO', entidadId: 'e-ie', aciertos: 1, desaciertos: 4, desactivadores: DOS });
    expect(reglaEsUsable(off)).toBe(false);
    expect(reglaEsUsable(mala)).toBe(false);
    const p = proponerEntidades(mov({ descripcion: 'compra de hielo' }), catalogo([off, mala]));
    expect(p.principal).toBeNull();
  });
  it('gana la regla más específica (patrón+categoría sobre categoría)', () => {
    const rc = regla({ id: 'rc', tipo: 'categoria', categoriaId: cat, entidadId: 'e-zg', origen: 'siembra' });
    const rp = regla({ id: 'rp', tipo: 'patron', patronNorm: 'GASOLINA CAMION ROJO', categoriaId: cat, entidadId: 'e-zr', aciertos: 3 });
    const p = proponerEntidades(mov({ categoriaId: cat, descripcion: 'gasolina camion rojo' }), catalogo([rc, rp]));
    expect(p.principal?.entidadId).toBe('e-zr');
  });
  it('dos reglas del mismo nivel hacia entidades distintas obligan a preguntar', () => {
    const a = regla({ id: 'a', tipo: 'patron', patronNorm: 'PAGO X', entidadId: 'e-ie', aciertos: 5 });
    const b = regla({ id: 'b', tipo: 'patron', patronNorm: 'PAGO X', entidadId: 'e-pm', aciertos: 5 });
    const p = proponerEntidades(mov({ descripcion: 'pago x' }), catalogo([a, b]));
    expect(p.decision).toBe('preguntar');
    expect(p.motivoCola).toBe('ambigua');
  });
  it('una regla nunca llega a 1 ni supera el tope; sin promoción queda bajo el umbral alto', () => {
    const r = regla({ tipo: 'patron', patronNorm: 'X', entidadId: 'e-ie', aciertos: 1 });
    expect(puntajeDeRegla(r)).toBeLessThan(UMBRAL_ALTA);
    expect(confianzaDeRegla(regla({ aciertos: 1000 }))).toBeLessThan(1);
  });
  it('la regla de una entidad archivada no se usa', () => {
    const r = regla({ tipo: 'categoria', categoriaId: cat, entidadId: 'e-ar', origen: 'siembra' });
    const p = proponerEntidades(mov({ categoriaId: cat, descripcion: 'x' }), catalogo([r]));
    expect(p.principal).toBeNull();
  });
  it('una regla de alias sembrada se suma a los aliases del nombre', () => {
    const r = regla({ tipo: 'alias', patronNorm: 'CHAMO CAMION', entidadId: 'e-zg', origen: 'siembra' });
    const p = proponerEntidades(mov({ descripcion: 'repuesto para chamo camion' }), catalogo([r]));
    expect(p.principal?.entidadId).toBe('e-zg');
    expect(p.principal?.reglaId).toBe('r1');
  });
});

describe('el aprendizaje no se puede envenenar ni sabotear', () => {
  const cat = 'cat-x';
  it('un solo usuario no puede promover una regla aprendida, por muchas veces que confirme', () => {
    const r = regla({ tipo: 'patron', patronNorm: 'COMPRA DE HIELO', entidadId: 'e-ie', aciertos: 10, confirmadores: ['u1'] });
    expect(reglaEstaPromovida(r)).toBe(false);
    const p = proponerEntidades(mov({ descripcion: 'compra de hielo' }), catalogo([r]));
    expect(p.decision).toBe('sugerir');
    expect(p.principal!.puntaje).toBeLessThan(UMBRAL_ALTA);
  });
  it('dos usuarios distintos sí la promueven', () => {
    const r = regla({ tipo: 'patron', patronNorm: 'COMPRA DE HIELO', entidadId: 'e-ie', aciertos: 2, confirmadores: DOS });
    expect(reglaEstaPromovida(r)).toBe(true);
    expect(proponerEntidades(mov({ descripcion: 'compra de hielo' }), catalogo([r])).decision).toBe('asignar');
  });
  it('una regla de categoría aprendida NUNCA es ancla: no se impone sobre el texto de la nota', () => {
    const r = regla({ tipo: 'categoria', categoriaId: cat, entidadId: 'e-zg', aciertos: 9, confirmadores: DOS });
    const p = proponerEntidades(mov({ categoriaId: cat, descripcion: 'gasolina Olga Ramos' }), catalogo([r]));
    expect(p.decision).toBe('preguntar');
    expect(p.motivoCola).toBe('ambigua');
    expect(p.secundaria).toBeNull();
  });
  it('una regla de categoría pendiente de aprobación no se usa', () => {
    const r = regla({ tipo: 'categoria', categoriaId: cat, entidadId: 'e-zg', aciertos: 9, confirmadores: DOS, aprobada: false });
    expect(reglaEsUsable(r)).toBe(false);
    expect(proponerEntidades(mov({ categoriaId: cat, descripcion: 'x' }), catalogo([r])).principal).toBeNull();
  });
  it('un solo usuario no desactiva ni baja una regla sembrada, aunque la corrija muchas veces', () => {
    const r = regla({ tipo: 'categoria', categoriaId: cat, entidadId: 'e-zg', origen: 'siembra', desaciertos: 10, desactivadores: ['u1'] });
    expect(reglaEsUsable(r)).toBe(true);
    expect(puntajeDeRegla(r)).toBe(PUNTAJES.categoriaSembrada);
    const dos = { ...r, desactivadores: DOS };
    expect(reglaEsUsable(dos)).toBe(false);
  });
});

describe('lo que el motor NUNCA hace', () => {
  it('no actúa sobre anulados', () => {
    const p = proponerEntidades(mov({ anulado: true, proveedorId: 'p-ie' }), catalogo());
    expect(p).toMatchObject({ decision: 'omitir', motivoOmision: 'anulado', principal: null });
  });
  it('no reasigna lo confirmado por una persona', () => {
    const p = proponerEntidades(
      mov({ proveedorId: 'p-ie', asignacionActual: { entidadId: 'e-pm', estado: 'confirmada', puntaje: null } }), catalogo(),
    );
    expect(p).toMatchObject({ decision: 'omitir', motivoOmision: 'confirmado_por_persona' });
  });
  it('no pisa un "No aplica" puesto por una persona, pero sí reevalúa el automático', () => {
    const humano = proponerEntidades(
      mov({ proveedorId: 'p-ie', asignacionActual: { entidadId: null, estado: 'no_aplica', puntaje: null, fuente: 'manual' } }), catalogo(),
    );
    expect(humano.decision).toBe('omitir');
    const auto = proponerEntidades(
      mov({ proveedorId: 'p-ie', asignacionActual: { entidadId: null, estado: 'no_aplica', puntaje: 0.95, fuente: 'traslado' } }), catalogo(),
    );
    expect(auto.decision).toBe('asignar');
  });
  it('no pisa lo importado pendiente de visto bueno', () => {
    const p = proponerEntidades(
      mov({ proveedorId: 'p-ie', asignacionActual: { entidadId: 'e-pm', estado: 'importada', puntaje: null } }), catalogo(),
    );
    expect(p.decision).toBe('omitir');
  });
  it('una asignación automática previa sí se puede reevaluar', () => {
    const p = proponerEntidades(
      mov({ proveedorId: 'p-ie', asignacionActual: { entidadId: 'e-pm', estado: 'automatica', puntaje: 0.9 } }), catalogo(),
    );
    expect(p.decision).toBe('asignar');
    expect(p.principal?.entidadId).toBe('e-ie');
  });
  it('no crea entidades: un nombre desconocido solo se avisa', () => {
    const p = proponerEntidades(mov({ descripcion: 'pago al proveedor Pedro Ejemplo' }), catalogo());
    expect(p.principal).toBeNull();
    expect(p.nombresNoReconocidos).toEqual(['PEDRO EJEMPLO']);
    expect(catalogo().entidades.size).toBe(TODAS.filter(e => e.activo).length);
  });
  it('un nombre que SÍ está en el catálogo no se marca como desconocido', () => {
    const p = proponerEntidades(mov({ descripcion: 'pago al proveedor Olga Ramos' }), catalogo());
    expect(p.nombresNoReconocidos).toEqual([]);
  });
  it('no muta sus entradas', () => {
    const m = mov({ descripcion: 'pago a Olga Ramos', asignacionActual: { entidadId: 'e-ie', estado: 'automatica', puntaje: 0.9 } });
    const copia = JSON.parse(JSON.stringify(m));
    const reglas = [regla({ tipo: 'categoria', categoriaId: 'x', entidadId: 'e-zg', origen: 'siembra' })];
    const copiaReglas = JSON.parse(JSON.stringify(reglas));
    proponerEntidades(m, catalogo(reglas));
    expect(m).toEqual(copia);
    expect(reglas).toEqual(copiaReglas);
  });
});

describe('detectarNombresNoReconocidos', () => {
  it('corta en palabras de enlace y no confunde "pago a factura"', () => {
    const conocidas = new Set<string>(['OLGA']);
    expect(detectarNombresNoReconocidos(tokensDe('PAGO A FACTURA 123'), conocidas)).toEqual([]);
    expect(detectarNombresNoReconocidos(tokensDe('PAGADO A SR LUIS PRUEBA POR VIAJE'), conocidas)).toEqual(['LUIS PRUEBA']);
    expect(detectarNombresNoReconocidos(tokensDe('PROVEEDOR LUIS PRUEBA POR VIAJE'), conocidas)).toEqual(['LUIS PRUEBA']);
  });
});
