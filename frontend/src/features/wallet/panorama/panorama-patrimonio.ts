/** Resumen de patrimonio del Panorama (lógica pura, TOCA DINERO).
 *
 *  Patrimonio = cajas + por cobrar − por pagar + mesa de cambio (neto con cambistas) + inversiones (valor manual)
 *               + inventario a costo.
 *  Cada término trae su fuente y su estado. Un término que no está 'listo' (cargando, sin permiso, error, sin datos) NO se
 *  suma como cero: el total es PARCIAL y lo dice. Mientras algún término carga no hay total (null), para no mostrar una
 *  cifra que luego cambie. Un término listo con avisos (cuentas sin convertir, productos sin costo...) también vuelve el total
 *  parcial. */
import type { Banca } from '@shared/types/index.js';
import { totalEnUsd } from '../wallet-grupos';
import type { ParTerceros } from './panorama-terceros';
import type { ResumenInventario } from './panorama-inventario';
import type { ResumenMesa } from './panorama-mesa';
import type { ResumenInversiones } from './panorama-inversiones';

export type ClaveTermino = 'cajas' | 'porCobrar' | 'porPagar' | 'mesa' | 'inversiones' | 'inventario';
export type EstadoFuente = 'cargando' | 'sinPermiso' | 'error' | 'sinDatos' | 'listo';

export interface TerminoPatrimonio {
  clave: ClaveTermino;
  etiqueta: string;
  /** De dónde sale la cifra. */
  fuente: string;
  estado: EstadoFuente;
  /** Cifra tal como se muestra (por pagar es positivo: lo que debemos). null si no está listo. */
  valorUsd: number | null;
  /** Lo que aporta al total (por pagar resta). null si no está listo. */
  aporteUsd: number | null;
  /** Salvedades que vuelven el total PARCIAL. */
  avisos: readonly string[];
  /** Aclaraciones que no afectan que el total sea completo. */
  notas: readonly string[];
  /** true si el término está listo pero una de sus fuentes no se puede ver por permiso (cifra incompleta por permiso). */
  permisoParcial: boolean;
}

export interface ResumenPatrimonio {
  terminos: readonly TerminoPatrimonio[];
  /** Suma de los términos listos; null mientras algo carga o si ninguno está listo. */
  totalUsd: number | null;
  cargando: boolean;
  /** true si algún término es ilegible por falta de permiso: entonces NO hay cifra total (sería engañosa). */
  sinPermiso: boolean;
  /** true solo si TODOS los términos están listos y sin avisos. */
  completo: boolean;
  /** Etiquetas de los términos que no entran en el total. */
  noIncluidos: readonly string[];
}

const aCentavos = (n: number): number => Math.round((n + Number.EPSILON) * 100);

function termino(clave: ClaveTermino, etiqueta: string, fuente: string, estado: EstadoFuente, valorUsd: number | null, signo: 1 | -1, avisos: string[] = [], notas: string[] = []): TerminoPatrimonio {
  const listo = estado === 'listo' && valorUsd !== null && Number.isFinite(valorUsd);
  return {
    clave, etiqueta, fuente, estado: listo || estado !== 'listo' ? estado : 'error',
    valorUsd: listo ? valorUsd : null,
    aporteUsd: listo ? (signo * aCentavos(valorUsd as number)) / 100 : null,
    avisos,
    notas,
    permisoParcial: false,
  };
}

// ---- cajas ------------------------------------------------------------------------------------------------------------

export interface EntradaCajas {
  estado: EstadoFuente;
  cuentas: readonly Banca[];
  /** Tasa Bs por USD (Binance). */
  tasaBsPorUsd: number | null;
  tasaCargando: boolean;
  /** true si el usuario no es superadmin (el servidor solo le manda sus cuentas asignadas). */
  soloCuentasAsignadas: boolean;
}

export function terminoCajas(e: EntradaCajas): TerminoPatrimonio {
  const base = { clave: 'cajas' as const, etiqueta: 'Cajas y cuentas', fuente: 'Saldos de las cuentas (Wallet)' };
  if (e.estado !== 'listo') return termino(base.clave, base.etiqueta, base.fuente, e.estado, null, 1);
  // El selector global de cuentas NO filtra el patrimonio: el resto de términos no se filtra y el total mezclaría alcances.
  const cuentas = e.cuentas;
  const hayBs = cuentas.some(c => c.moneda === 'VES');
  if (hayBs && e.tasaCargando) return termino(base.clave, base.etiqueta, base.fuente, 'cargando', null, 1);
  const { totalUsd, omitidas } = totalEnUsd(cuentas, e.tasaBsPorUsd);
  const avisos: string[] = [];
  if (omitidas > 0) avisos.push(`${omitidas} ${omitidas === 1 ? 'cuenta no suma' : 'cuentas no suman'} (sin tasa o moneda sin conversión a USD).`);
  if (e.soloCuentasAsignadas) avisos.push('Solo incluye las cuentas asignadas a tu usuario.');
  return termino(base.clave, base.etiqueta, base.fuente, 'listo', totalUsd, 1, avisos);
}

// ---- por cobrar / por pagar -------------------------------------------------------------------------------------------

export interface EntradaTerceros {
  proveedores: EstadoFuente;
  clientes: EstadoFuente;
  /** Resultado de construirTerceros con lo que sí se pudo leer. */
  terceros: ParTerceros;
  /** true si el usuario no es superadmin (los proveedores ocultos no vienen en su lista). */
  sinOcultos: boolean;
}

/** Estado conjunto de las dos fuentes: listo si al menos una se leyó y ninguna sigue cargando. */
export function estadoConjunto(a: EstadoFuente, b: EstadoFuente): EstadoFuente {
  if (a === 'cargando' || b === 'cargando') return 'cargando';
  if (a === 'listo' || b === 'listo') return 'listo';
  if (a === 'error' || b === 'error') return 'error';
  return a === 'sinPermiso' && b === 'sinPermiso' ? 'sinPermiso' : 'sinDatos';
}

function avisosTerceros(e: EntradaTerceros): string[] {
  const avisos: string[] = [];
  if (e.proveedores !== 'listo') avisos.push('No incluye proveedores (no se pudieron leer o no tienes permiso).');
  if (e.clientes !== 'listo') avisos.push('No incluye clientes (no se pudieron leer o no tienes permiso).');
  if (e.terceros.descartados > 0) avisos.push(`${e.terceros.descartados} saldos con número no válido no se suman.`);
  if (e.sinOcultos) avisos.push('Puede haber terceros ocultos que no aparecen para tu usuario.');
  return avisos;
}

export function terminosTerceros(e: EntradaTerceros): [TerminoPatrimonio, TerminoPatrimonio] {
  const estado = estadoConjunto(e.proveedores, e.clientes);
  const avisos = estado === 'listo' ? avisosTerceros(e) : [];
  const fuente = 'Saldos de clientes y proveedores (estados de cuenta)';
  const permisoParcial = e.proveedores === 'sinPermiso' || e.clientes === 'sinPermiso';
  return [
    { ...termino('porCobrar', 'Por cobrar', fuente, estado, e.terceros.nosDeben.totalUsd, 1, avisos), permisoParcial },
    { ...termino('porPagar', 'Por pagar', fuente, estado, e.terceros.debemos.totalUsd, -1, avisos), permisoParcial },
  ];
}

// ---- resto de términos ------------------------------------------------------------------------------------------------

export const terminoMesa = (estado: EstadoFuente, mesa: ResumenMesa | null): TerminoPatrimonio =>
  termino('mesa', 'Mesa de cambio (neto con cambistas)', 'Saldos de los cambistas', estado, mesa?.netoUsd ?? null, 1);

export function terminoInversiones(estado: EstadoFuente, r: ResumenInversiones | null): TerminoPatrimonio {
  const notas = ['Valor manual, no es precio de mercado.'];
  if (r && r.desactualizadas > 0) notas.push(`${r.desactualizadas} sin actualizar hace tiempo.`);
  return termino('inversiones', 'Inversiones', 'Valores manuales en USD', estado, r?.totalUsd ?? null, 1, [], estado === 'listo' ? notas : []);
}

export function terminoInventario(estado: EstadoFuente, r: ResumenInventario | null, sinOcultos: boolean): TerminoPatrimonio {
  const fuente = 'Inventario a costo (facturas de compra)';
  if (estado === 'listo' && r && r.estado === 'sinCosto') return termino('inventario', 'Inventario a costo', fuente, 'sinDatos', null, 1);
  const avisos: string[] = [];
  if (r && r.total.productosSinCosto > 0) avisos.push(`${r.total.productosSinCosto} productos sin costo cargado no suman.`);
  if (sinOcultos) avisos.push('Puede haber productos ocultos que no aparecen para tu usuario.');
  return termino('inventario', 'Inventario a costo', fuente, estado, r?.total.valorUsd ?? null, 1, estado === 'listo' ? avisos : []);
}

// ---- total --------------------------------------------------------------------------------------------------------------

export function resumirPatrimonio(terminos: readonly TerminoPatrimonio[]): ResumenPatrimonio {
  const cargando = terminos.some(t => t.estado === 'cargando');
  const sinPermiso = terminos.some(t => t.estado === 'sinPermiso' || t.permisoParcial);
  const listos = terminos.filter(t => t.aporteUsd !== null);
  const noIncluidos = terminos.filter(t => t.aporteUsd === null).map(t => t.etiqueta);
  const total = listos.reduce((acc, t) => acc + aCentavos(t.aporteUsd as number), 0) / 100;
  return {
    terminos,
    totalUsd: cargando || sinPermiso || listos.length === 0 ? null : total,
    cargando,
    sinPermiso,
    completo: noIncluidos.length === 0 && terminos.every(t => t.avisos.length === 0),
    noIncluidos,
  };
}
