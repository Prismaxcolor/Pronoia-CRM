/** Lógica pura de la sección Inversiones (valor manual en USD, TOCA DINERO): antigüedad de la valoración, resumen,
 *  lectura de un monto escrito a mano en formato es-VE y validación del formulario. */
import type { Inversion } from '@shared/types/panorama.js';
import { DIAS_INVERSION_DESACTUALIZADA } from './panorama-config';

const MS_DIA = 24 * 60 * 60 * 1000;
const VALOR_MAXIMO_USD = 999_999_999_999;

/** Días enteros entre una fecha YYYY-MM-DD y "hoy" (YYYY-MM-DD); null si alguna no es válida. Nunca negativo. */
export function diasDesde(fecha: string, hoy: string): number | null {
  const f = Date.parse(`${fecha}T00:00:00Z`);
  const h = Date.parse(`${hoy}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(f) || Number.isNaN(h)) return null;
  return Math.max(0, Math.round((h - f) / MS_DIA));
}

export const estaDesactualizada = (i: Pick<Inversion, 'fechaValoracion'>, hoy: string, umbral = DIAS_INVERSION_DESACTUALIZADA): boolean => {
  const d = diasDesde(i.fechaValoracion, hoy);
  return d !== null && d > umbral;
};

export interface ResumenInversiones {
  totalUsd: number;
  cantidad: number;
  desactualizadas: number;
  /** Fecha de valoración más vieja entre las inversiones (null si no hay). */
  fechaMasAntigua: string | null;
}

export function resumirInversiones(lista: readonly Inversion[], hoy: string): ResumenInversiones {
  const validas = lista.filter(i => Number.isFinite(i.valorUsd));
  const centavos = validas.reduce((acc, i) => acc + Math.round((i.valorUsd + Number.EPSILON) * 100), 0);
  const fechas = lista.map(i => i.fechaValoracion).sort();
  return {
    totalUsd: centavos / 100,
    cantidad: lista.length,
    desactualizadas: lista.filter(i => estaDesactualizada(i, hoy)).length,
    fechaMasAntigua: fechas[0] ?? null,
  };
}

/** Lee "1.234,56", "1234,56", "1234.56" o "1.234" (miles). null si no es un número válido. Nunca interpreta basura. */
export function parsearMontoUsd(texto: string): number | null {
  const t = texto.replace(/\s+/g, '').replace(/^\$/, '');
  if (t === '' || !/^\d[\d.,]*$/.test(t)) return null;
  let normal: string;
  if (t.includes(',')) normal = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) normal = t.replace(/\./g, '');
  else normal = t;
  if (!/^\d+(\.\d+)?$/.test(normal)) return null;
  const n = Number(normal);
  return Number.isFinite(n) ? n : null;
}

export interface EntradaFormularioInversion {
  nombre: string;
  tipoActivo: string;
  valorTexto: string;
  fechaValoracion: string;
  nota: string;
}

export interface ResultadoFormulario {
  errores: Partial<Record<keyof EntradaFormularioInversion, string>>;
  /** Presente solo si no hay errores. */
  valor?: { nombre: string; tipoActivo: string; valorUsd: number; fechaValoracion: string; nota: string | null };
}

/** Misma regla que el backend (schemas/panorama.ts), para avisar antes de enviar. El servidor vuelve a validar. */
export function validarFormularioInversion(e: EntradaFormularioInversion, hoy: string): ResultadoFormulario {
  const errores: ResultadoFormulario['errores'] = {};
  const nombre = e.nombre.trim();
  const tipoActivo = e.tipoActivo.trim().toUpperCase();
  const valor = parsearMontoUsd(e.valorTexto);
  if (!nombre) errores.nombre = 'El nombre es obligatorio.';
  else if (nombre.length > 120) errores.nombre = 'El nombre es demasiado largo.';
  if (!tipoActivo) errores.tipoActivo = 'El tipo de activo es obligatorio.';
  else if (tipoActivo.length > 20 || !/^[A-Z0-9][A-Z0-9 ._-]*$/.test(tipoActivo)) errores.tipoActivo = 'Tipo de activo no válido (hasta 20 letras o números).';
  if (valor === null) errores.valorTexto = 'Escribe un valor en USD, por ejemplo 1.250,00.';
  else if (valor > VALOR_MAXIMO_USD) errores.valorTexto = 'El valor es demasiado grande.';
  const dias = diasDesde(e.fechaValoracion, hoy);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.fechaValoracion) || dias === null) errores.fechaValoracion = 'Indica la fecha de valoración.';
  else if (e.fechaValoracion > hoy) errores.fechaValoracion = 'La fecha de valoración no puede ser futura.';
  if (e.nota.trim().length > 500) errores.nota = 'La nota admite hasta 500 caracteres.';
  if (Object.keys(errores).length > 0 || valor === null) return { errores };
  return {
    errores,
    valor: {
      nombre, tipoActivo, valorUsd: Math.round((valor + Number.EPSILON) * 100) / 100,
      fechaValoracion: e.fechaValoracion, nota: e.nota.trim() || null,
    },
  };
}
