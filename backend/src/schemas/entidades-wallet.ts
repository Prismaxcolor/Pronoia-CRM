import { z } from 'zod';
import { esColorCategoriaValido, normalizarColorCategoria } from '../utils/categoria-wallet.js';

/** Tope de movimientos por pasada de reevaluación (acota el trabajo y las escrituras de una petición). */
export const MAX_LOTE_REEVALUAR = 100;
export const MAX_LIMITE_PAGINA = 50;
export const LIMITE_PAGINA_POR_DEFECTO = 10;
export const MAX_IDS_ASIGNACIONES = 200;
export const MAX_BANCAS_ASIGNACIONES = 50;
const MAX_ROLES = 6;
const MAX_LARGO_BUSQUEDA = 80;
const MAX_LARGO_DESCRIPCION_BORRADOR = 500;

export const CLASES_ENTIDAD = ['persona', 'empresa', 'vehiculo', 'otra'] as const;

const nombreSchema = z.string().trim().min(1, 'El nombre es obligatorio.').max(80, 'El nombre es demasiado largo (máximo 80).');
const uuidSchema = z.string().uuid('Identificador inválido.');
const colorSchema = z
  .string()
  .transform(normalizarColorCategoria)
  .refine(esColorCategoriaValido, 'Color inválido: usa el formato #RRGGBB.');
const rolesSchema = z
  .array(z.string().trim().min(1).max(30))
  .max(MAX_ROLES, `Máximo ${MAX_ROLES} roles.`)
  .transform(r => [...new Set(r)]);

/** Sin fichas ni vínculos: crear una persona aquí NUNCA crea un proveedor, cliente ni estado de cuenta. */
export const crearEntidadSchema = z.object({
  nombre: nombreSchema,
  clase: z.enum(CLASES_ENTIDAD, { message: 'Clase inválida.' }).default('persona'),
  roles: rolesSchema.default([]),
  color: colorSchema.nullable().optional().transform(v => v ?? null),
}).strict();

export const actualizarEntidadSchema = z
  .object({
    nombre: nombreSchema.optional(),
    clase: z.enum(CLASES_ENTIDAD, { message: 'Clase inválida.' }).optional(),
    roles: rolesSchema.optional(),
    color: colorSchema.nullable().optional(),
    /** false = archivar (las entidades nunca se borran); true = restaurar. */
    activo: z.boolean().optional(),
  })
  .strict()
  .refine(d => Object.values(d).some(v => v !== undefined), 'No hay nada que cambiar.');

const numeroEntero = (max: number, defecto: number, min = 0) =>
  z.string().optional().transform(v => (v === undefined || v === '' ? defecto : Number(v)))
    .pipe(z.number().int('Número inválido.').min(min, 'Número inválido.').max(max, `El máximo es ${max}.`));

const booleanoTexto = z.enum(['true', 'false']).optional().transform(v => v === 'true');

export const filtroCatalogoSchema = z.object({
  busqueda: z.string().trim().max(MAX_LARGO_BUSQUEDA, 'Búsqueda demasiado larga.').optional().transform(v => v ?? ''),
  incluirArchivadas: booleanoTexto,
  limite: numeroEntero(200, 100, 1),
  desplazamiento: numeroEntero(100_000, 0),
});

export const filtroColaSchema = z.object({
  motivo: z.enum(['sin_senal', 'ambigua', 'confianza_media']).optional(),
  incluirPospuestas: booleanoTexto,
  limite: numeroEntero(MAX_LIMITE_PAGINA, LIMITE_PAGINA_POR_DEFECTO, 1),
  desplazamiento: numeroEntero(100_000, 0),
});

const listaUuids = (max: number, mensaje: string) =>
  z.string().transform(v => [...new Set(v.split(',').map(x => x.trim()).filter(Boolean))])
    .pipe(z.array(uuidSchema).max(max, mensaje));
const fechaSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida: usa AAAA-MM-DD.')
  .refine(v => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'Fecha inválida.');

/**
 * Dos formas excluyentes: `ids` (hasta 200 movimientos) o `desde` + `hasta` (más `bancaIds` opcional, hasta 50 cuentas)
 * con `limite` y `desplazamiento` de movimientos. Nunca se lee el total de la tabla sin acotar.
 */
export const filtroAsignacionesSchema = z.object({
  ids: listaUuids(MAX_IDS_ASIGNACIONES, `Máximo ${MAX_IDS_ASIGNACIONES} movimientos.`).optional(),
  desde: fechaSchema.optional(),
  hasta: fechaSchema.optional(),
  bancaIds: listaUuids(MAX_BANCAS_ASIGNACIONES, `Máximo ${MAX_BANCAS_ASIGNACIONES} cuentas.`).optional().transform(v => v ?? []),
  limite: numeroEntero(MAX_IDS_ASIGNACIONES, MAX_IDS_ASIGNACIONES, 1),
  desplazamiento: numeroEntero(100_000, 0),
}).superRefine((d, ctx) => {
  const porIds = d.ids !== undefined;
  const porRango = d.desde !== undefined || d.hasta !== undefined;
  if (porIds === porRango) {
    ctx.addIssue({ code: 'custom', message: 'Indica los movimientos (ids) o un rango de fechas (desde y hasta).' });
  } else if (porIds && d.ids!.length === 0) {
    ctx.addIssue({ code: 'custom', path: ['ids'], message: 'Indica los movimientos.' });
  } else if (porRango && (d.desde === undefined || d.hasta === undefined || d.desde > d.hasta)) {
    ctx.addIssue({ code: 'custom', message: 'El rango necesita desde y hasta, con desde no posterior a hasta.' });
  }
});

/** Parámetros de un borrador de movimiento (el formulario "+") para pedir sugerencias. */
export const borradorSugerenciaSchema = z.object({
  tipo: z.enum(['ingreso', 'egreso', 'transferencia']),
  descripcion: z.string().max(MAX_LARGO_DESCRIPCION_BORRADOR).optional().transform(v => v ?? ''),
  beneficiario: z.string().max(MAX_LARGO_DESCRIPCION_BORRADOR).optional(),
  categoriaId: uuidSchema.optional(),
  bancaOrigenId: uuidSchema.optional(),
  bancaDestinoId: uuidSchema.optional(),
  proveedorId: uuidSchema.optional(),
  clienteId: uuidSchema.optional(),
  mesaCambistaId: uuidSchema.optional(),
});

/** `principal`: una persona o "No aplica". `secundaria`: opcional, solo con una principal real. */
export const asignarEntidadesSchema = z
  .object({
    principal: z.union([
      z.object({ entidadId: uuidSchema }).strict(),
      z.object({ noAplica: z.literal(true) }).strict(),
    ]),
    secundaria: z.object({ entidadId: uuidSchema }).strict().nullable().optional(),
  })
  .strict()
  .superRefine((d, ctx) => {
    if (!d.secundaria) return;
    if ('noAplica' in d.principal) {
      ctx.addIssue({ code: 'custom', path: ['secundaria'], message: '"No aplica" no lleva una segunda persona.' });
    } else if (d.principal.entidadId === d.secundaria.entidadId) {
      ctx.addIssue({ code: 'custom', path: ['secundaria'], message: 'La segunda persona no puede ser la misma que la principal.' });
    }
  });

export const reevaluarSchema = z
  .object({
    movimientoIds: z.array(uuidSchema).min(1, 'Indica al menos un movimiento.').max(MAX_LOTE_REEVALUAR, `Máximo ${MAX_LOTE_REEVALUAR} movimientos por pasada.`),
  })
  .strict()
  .transform(d => ({ movimientoIds: [...new Set(d.movimientoIds)] }));

export type CrearEntidadInput = z.infer<typeof crearEntidadSchema>;
export type ActualizarEntidadInput = z.infer<typeof actualizarEntidadSchema>;
export type FiltroCatalogo = z.infer<typeof filtroCatalogoSchema>;
export type FiltroAsignaciones = z.infer<typeof filtroAsignacionesSchema>;
export type FiltroCola = z.infer<typeof filtroColaSchema>;
export type BorradorSugerencia = z.infer<typeof borradorSugerenciaSchema>;
export type AsignarEntidadesInput = z.infer<typeof asignarEntidadesSchema>;
