/**
 * Aprendizaje de las etiquetas por persona (puro): qué reglas se refuerzan, se penalizan, se crean o se
 * desactivan cuando una PERSONA confirma, corrige o marca "No aplica". Diseño §2.4.
 *
 * Reglas del juego:
 *  - Solo aprende de decisiones humanas: una asignación automática no refuerza nada hasta que alguien la confirma.
 *  - No aprende de movimientos anulados.
 *  - Una regla aprendida actúa sola con CONFIRMACIONES_PARA_AUTO confirmaciones (ver entidades-motor.ts).
 *  - Una regla cuya confianza baja de CONFIANZA_DESACTIVAR se desactiva.
 *  - La regla de categoría solo se crea con 3+ confirmaciones y 90 % de acierto en esa categoría.
 */
import { CONFIANZA_DESACTIVAR, confianzaDeRegla, desaciertosEfectivos, type Candidato, type MovimientoMotor, type Propuesta, type ReglaMotor } from './entidades-motor.js';
import { huellaDeNota } from './entidades-texto.js';

export const CONFIRMACIONES_MIN_CATEGORIA = 3;
export const ACIERTO_MIN_CATEGORIA = 0.9;
/** Largo mínimo de la huella de una nota para aprender un patrón (evita aprender de "." o de una letra). */
const MIN_LARGO_HUELLA = 3;
const MAX_LARGO_HUELLA = 200;

export interface EleccionHumana {
  /** null = "No aplica". */
  entidadId: string | null;
  /** 'manual' = una persona eligió/confirmó; 'automatica' = el motor (no se aprende). */
  origen: 'manual' | 'automatica';
}

export interface NuevaReglaPlan {
  tipo: 'patron';
  patronNorm: string;
  bancaId: null;
  categoriaId: string | null;
  entidadId: string | null;
  accion: 'asignar' | 'no_aplica';
}

export interface PlanAprendizaje {
  reforzar: string[];
  penalizar: string[];
  crear: NuevaReglaPlan[];
}

const PLAN_VACIO: PlanAprendizaje = { reforzar: [], penalizar: [], crear: [] };

const mismaMeta = (r: Pick<ReglaMotor, 'entidadId' | 'accion'>, entidadId: string | null): boolean =>
  (r.accion === 'no_aplica' ? null : r.entidadId) === entidadId;

/** Reglas que influyeron en la propuesta: la principal y las demás sugerencias. */
function reglasDeLaPropuesta(propuesta: Propuesta | null): Candidato[] {
  if (!propuesta) return [];
  const todos = [propuesta.principal, propuesta.secundaria, ...propuesta.candidatos].filter((c): c is Candidato => c !== null);
  return todos.filter((c, i) => c.reglaId !== null && todos.findIndex(x => x.reglaId === c.reglaId) === i);
}

function reglaDeHuella(reglas: readonly ReglaMotor[], huella: string, categoriaId: string | null): ReglaMotor[] {
  return reglas.filter(r => r.tipo === 'patron' && r.patronNorm === huella && r.categoriaId === categoriaId && r.bancaId === null);
}

/**
 * Plan de aprendizaje de UNA decisión humana. `reglas` son las reglas existentes (todas, activas o no) para no
 * duplicar el patrón. No escribe nada: el servicio aplica el plan.
 */
export function planearAprendizaje(input: {
  movimiento: Pick<MovimientoMotor, 'descripcion' | 'categoriaId' | 'anulado'>;
  eleccion: EleccionHumana;
  propuesta: Propuesta | null;
  reglas: readonly ReglaMotor[];
}): PlanAprendizaje {
  const { movimiento, eleccion, propuesta, reglas } = input;
  if (movimiento.anulado || eleccion.origen !== 'manual') return PLAN_VACIO;
  const reforzar = new Set<string>();
  const penalizar = new Set<string>();
  for (const c of reglasDeLaPropuesta(propuesta)) {
    (c.entidadId === eleccion.entidadId ? reforzar : penalizar).add(c.reglaId as string);
  }
  const huella = huellaDeNota(movimiento.descripcion);
  const crear: NuevaReglaPlan[] = [];
  if (huella.length >= MIN_LARGO_HUELLA && huella.length <= MAX_LARGO_HUELLA) {
    const mismas = reglaDeHuella(reglas, huella, movimiento.categoriaId);
    const acertada = mismas.find(r => mismaMeta(r, eleccion.entidadId));
    mismas.filter(r => !mismaMeta(r, eleccion.entidadId)).forEach(r => penalizar.add(r.id));
    if (acertada) reforzar.add(acertada.id);
    else crear.push({
      tipo: 'patron', patronNorm: huella, bancaId: null, categoriaId: movimiento.categoriaId,
      entidadId: eleccion.entidadId, accion: eleccion.entidadId === null ? 'no_aplica' : 'asignar',
    });
  }
  for (const id of reforzar) penalizar.delete(id);
  return { reforzar: [...reforzar], penalizar: [...penalizar], crear };
}

/** true si una regla, con sus contadores ya actualizados, debe desactivarse. */
export function reglaDebeDesactivarse(r: Pick<ReglaMotor, 'aciertos' | 'desaciertos' | 'origen' | 'desactivadores'>): boolean {
  // Las correcciones solo cuentan si las dieron 2+ usuarios distintos (ver desaciertosEfectivos).
  return desaciertosEfectivos(r) > 0 && confianzaDeRegla(r) < CONFIANZA_DESACTIVAR;
}

/**
 * ¿Se crea una regla de categoría -> entidad? Hacen falta 3+ confirmaciones humanas en esa categoría y que al
 * menos el 90 % apunte a la MISMA entidad (o todas a "No aplica").
 */
export function debeCrearReglaDeCategoria(confirmacionesMismaMeta: number, confirmacionesTotales: number): boolean {
  if (confirmacionesTotales < CONFIRMACIONES_MIN_CATEGORIA || confirmacionesMismaMeta <= 0) return false;
  return confirmacionesMismaMeta / confirmacionesTotales >= ACIERTO_MIN_CATEGORIA;
}
