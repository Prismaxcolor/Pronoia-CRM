import { z } from 'zod';

const entero = (max: number, defecto: number, min = 0) =>
  z.string().optional().transform(v => (v === undefined || v === '' ? defecto : Number(v)))
    .pipe(z.number().int('Número inválido.').min(min, 'Número inválido.').max(max, `El máximo es ${max}.`));

/** Filtro de la lista de reglas aprendidas (solo administración). `estado`: pendientes de aprobación, activas o desactivadas. */
export const filtroReglasSchema = z.object({
  estado: z.enum(['pendiente', 'activa', 'inactiva']).optional(),
  tipo: z.enum(['alias', 'categoria', 'cuenta', 'patron']).optional(),
  limite: entero(100, 50, 1),
  desplazamiento: entero(100_000, 0),
});

export type FiltroReglas = z.infer<typeof filtroReglasSchema>;
export const ACCIONES_REGLA = ['desactivar', 'reactivar', 'aprobar'] as const;
export type AccionRegla = (typeof ACCIONES_REGLA)[number];
