import { describe, it, expect } from 'vitest';
import {
  planearAprendizaje, reglaDebeDesactivarse, debeCrearReglaDeCategoria,
} from '../src/utils/entidades-aprendizaje.js';
import { construirCatalogo, proponerEntidades, type EntidadMotor, type ReglaMotor, type MovimientoMotor } from '../src/utils/entidades-motor.js';

const FICHAS = { proveedorIds: [], clienteIds: [], cambistaIds: [], trabajadorIds: [], vehiculoIds: [] };
const ENTIDADES: EntidadMotor[] = [
  { id: 'e-a', nombre: 'ANA PEREZ', activo: true, fichas: FICHAS },
  { id: 'e-b', nombre: 'BETO LOPEZ', activo: true, fichas: FICHAS },
];
const regla = (p: Partial<ReglaMotor>): ReglaMotor => ({
  id: 'r1', tipo: 'patron', patronNorm: 'COMPRA DE HIELO', bancaId: null, categoriaId: null, entidadId: 'e-a', accion: 'asignar',
  aciertos: 0, desaciertos: 0, origen: 'aprendida', activa: true, ...p,
});
const mov = (p: Partial<MovimientoMotor> = {}): MovimientoMotor => ({
  tipo: 'egreso', descripcion: 'Compra de hielo 20', categoriaId: 'cat-1', bancaOrigenId: 'b1', bancaDestinoId: null,
  proveedorId: null, clienteId: null, mesaCambistaId: null, ...p,
});

describe('planearAprendizaje', () => {
  it('una confirmación nueva crea un patrón (sin números) y no toca nada más', () => {
    const plan = planearAprendizaje({ movimiento: mov(), eleccion: { entidadId: 'e-a', origen: 'manual' }, propuesta: null, reglas: [] });
    expect(plan.crear).toEqual([{ tipo: 'patron', patronNorm: 'COMPRA DE HIELO', bancaId: null, categoriaId: 'cat-1', entidadId: 'e-a', accion: 'asignar' }]);
    expect(plan.reforzar).toEqual([]);
    expect(plan.penalizar).toEqual([]);
  });
  it('"No aplica" aprende una regla no_aplica', () => {
    const plan = planearAprendizaje({ movimiento: mov(), eleccion: { entidadId: null, origen: 'manual' }, propuesta: null, reglas: [] });
    expect(plan.crear[0]).toMatchObject({ entidadId: null, accion: 'no_aplica' });
  });
  it('repetir lo mismo refuerza la regla existente en vez de duplicarla', () => {
    const existente = regla({ aciertos: 1, categoriaId: 'cat-1' });
    const plan = planearAprendizaje({ movimiento: mov(), eleccion: { entidadId: 'e-a', origen: 'manual' }, propuesta: null, reglas: [existente] });
    expect(plan.crear).toEqual([]);
    expect(plan.reforzar).toEqual(['r1']);
  });
  it('corregir hacia otra entidad penaliza la regla anterior y crea la nueva', () => {
    const existente = regla({ aciertos: 1, categoriaId: 'cat-1' });
    const plan = planearAprendizaje({ movimiento: mov(), eleccion: { entidadId: 'e-b', origen: 'manual' }, propuesta: null, reglas: [existente] });
    expect(plan.penalizar).toEqual(['r1']);
    expect(plan.crear[0]).toMatchObject({ entidadId: 'e-b' });
  });
  it('las reglas que causaron la propuesta se refuerzan si acertaron y se penalizan si fallaron', () => {
    const cat = construirCatalogo(ENTIDADES, [regla({ id: 'rx', patronNorm: 'COMPRA DE HIELO', entidadId: 'e-a', aciertos: 5 })]);
    const propuesta = proponerEntidades(mov({ categoriaId: null }), cat);
    expect(propuesta.principal?.reglaId).toBe('rx');
    const acierto = planearAprendizaje({ movimiento: mov({ categoriaId: null }), eleccion: { entidadId: 'e-a', origen: 'manual' }, propuesta, reglas: [] });
    expect(acierto.reforzar).toContain('rx');
    const fallo = planearAprendizaje({ movimiento: mov({ categoriaId: null }), eleccion: { entidadId: 'e-b', origen: 'manual' }, propuesta, reglas: [] });
    expect(fallo.penalizar).toContain('rx');
    expect(fallo.reforzar).not.toContain('rx');
  });
  it('no aprende de una asignación automática (no se refuerza a sí mismo)', () => {
    const plan = planearAprendizaje({ movimiento: mov(), eleccion: { entidadId: 'e-a', origen: 'automatica' }, propuesta: null, reglas: [] });
    expect(plan).toEqual({ reforzar: [], penalizar: [], crear: [] });
  });
  it('no aprende de un movimiento anulado', () => {
    const plan = planearAprendizaje({ movimiento: mov({ anulado: true }), eleccion: { entidadId: 'e-a', origen: 'manual' }, propuesta: null, reglas: [] });
    expect(plan).toEqual({ reforzar: [], penalizar: [], crear: [] });
  });
  it('una nota vacía o demasiado corta no crea patrón', () => {
    for (const d of ['', null, '12', 'a']) {
      const plan = planearAprendizaje({ movimiento: mov({ descripcion: d }), eleccion: { entidadId: 'e-a', origen: 'manual' }, propuesta: null, reglas: [] });
      expect(plan.crear).toEqual([]);
    }
  });
  it('no muta las reglas recibidas', () => {
    const reglas = [regla({ aciertos: 1, categoriaId: 'cat-1' })];
    const copia = JSON.parse(JSON.stringify(reglas));
    planearAprendizaje({ movimiento: mov(), eleccion: { entidadId: 'e-b', origen: 'manual' }, propuesta: null, reglas });
    expect(reglas).toEqual(copia);
  });
});

describe('reglaDebeDesactivarse', () => {
  const DOS = ['u1', 'u2'];
  it('se desactiva cuando la confianza baja de 0,5 por correcciones de 2+ usuarios', () => {
    expect(reglaDebeDesactivarse({ aciertos: 1, desaciertos: 3, origen: 'aprendida', desactivadores: DOS })).toBe(true);
    expect(reglaDebeDesactivarse({ aciertos: 3, desaciertos: 1, origen: 'aprendida', desactivadores: DOS })).toBe(false);
  });
  it('un solo usuario no la desactiva, por muchas correcciones que haga', () => {
    expect(reglaDebeDesactivarse({ aciertos: 1, desaciertos: 30, origen: 'aprendida', desactivadores: ['u1'] })).toBe(false);
    expect(reglaDebeDesactivarse({ aciertos: 1, desaciertos: 30, origen: 'aprendida' })).toBe(false);
  });
  it('sin desaciertos nunca se desactiva', () => {
    expect(reglaDebeDesactivarse({ aciertos: 0, desaciertos: 0, origen: 'aprendida', desactivadores: DOS })).toBe(false);
  });
  it('una regla sembrada resiste los primeros desaciertos', () => {
    expect(reglaDebeDesactivarse({ aciertos: 0, desaciertos: 2, origen: 'siembra', desactivadores: DOS })).toBe(false);
  });
});

describe('debeCrearReglaDeCategoria', () => {
  it('pide 3+ confirmaciones y 90 % a la misma meta', () => {
    expect(debeCrearReglaDeCategoria(2, 2)).toBe(false);
    expect(debeCrearReglaDeCategoria(3, 3)).toBe(true);
    expect(debeCrearReglaDeCategoria(9, 10)).toBe(true);
    expect(debeCrearReglaDeCategoria(8, 10)).toBe(false);
    expect(debeCrearReglaDeCategoria(0, 10)).toBe(false);
  });
});
