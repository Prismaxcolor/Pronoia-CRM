import { useMemo } from 'react';
import type { Banca, CategoriaWallet, Movimiento } from '@shared/types/index.js';
import { MONTO_OCULTO, formatearMonto } from '../wallet-grupos';
import type { ClavePeriodo, RangoFechas, SeleccionPeriodo } from '../wallet-periodos';
import type { ContextoEstadisticas } from './contexto';
import type { ContextoEnlace } from './estadisticas-enlaces';
import { mismoRango, mismoTramo } from './estadisticas-curvas';
import { bancasFueraDelFlujo, filtrarCuentasEstadisticas } from './estadisticas-filtros';
import { diasEnRango, prepararFlujo, type CriterioFlujoWallet } from './estadisticas-logica';
import { diasParaPromedio, historialComparable, periodosDeSeleccion } from './estadisticas-periodo';
import { soloCuentasActivas } from './estadisticas-saldos';

interface Entrada {
  /** Período móvil. Lo usa el Inicio (dona de 30D); Estadísticas manda `seleccion`, que tiene prioridad. */
  periodo: ClavePeriodo;
  seleccion?: SeleccionPeriodo;
  hoy: Date;
  /** Movimientos YA filtrados por cuentas y filtro rápido (ver `filtrarMovimientosEstadisticas`). */
  movimientos: readonly Movimiento[];
  /** Movimientos de las cuentas elegidas SIN filtro rápido: deciden si hay historial para comparar. Sin ellos se usan `movimientos`. */
  historial?: readonly Movimiento[];
  /** Cuentas activas y archivadas. */
  cuentas: readonly Banca[];
  /** Cuentas elegidas: recortan las cuentas de Saldo y Activos (vacío = todas). Los nombres de cuentas archivadas no se recortan. */
  idsCuentas?: readonly string[];
  /** Parte del contexto que viaja a Registros (cuentas de `?banca=` y filtro rápido). */
  enlaceExtra?: Pick<ContextoEnlace, 'cuentas' | 'rapido'>;
  indiceCategorias: ReadonlyMap<string, CategoriaWallet>;
  errorCategorias: string | null;
  tasaBinance: number | null;
  cargandoTasas: boolean;
  ocultarCantidades: boolean;
  /** Estadísticas mide el flujo según la Wallet. Inicio conserva su resumen de gastos actual. */
  usarCriterioFlujoWallet?: boolean;
}

/** Flujo del período anterior, o null si no hay historial comparable (los datos empiezan después de que arranca ese período). */
const flujoComparable = (movimientos: readonly Movimiento[], historial: readonly Movimiento[], rango: RangoFechas, criterio?: CriterioFlujoWallet) =>
  (historialComparable(historial, rango) ? prepararFlujo(movimientos, rango, criterio) : null);

/** Arma el contexto que la pantalla de Estadísticas reparte a cada pestaña (períodos, flujos preparados y formateo de montos). */
export function useContextoEstadisticas(e: Entrada): ContextoEstadisticas {
  const { periodo, hoy, movimientos, cuentas, indiceCategorias, errorCategorias, tasaBinance, cargandoTasas, ocultarCantidades, idsCuentas, enlaceExtra } = e;
  const historialCompleto = e.historial ?? movimientos;
  const usarCriterio = e.usarCriterioFlujoWallet;
  const seleccion = useMemo<SeleccionPeriodo>(() => e.seleccion ?? { tipo: 'rapido', clave: periodo }, [e.seleccion, periodo]);
  return useMemo<ContextoEstadisticas>(() => {
    const p = periodosDeSeleccion(seleccion, hoy);
    const bancasExcluidas = usarCriterio ? bancasFueraDelFlujo(cuentas) : undefined;
    const criterio = usarCriterio ? { categorias: indiceCategorias, bancasExcluidas } : undefined;
    const historial = bancasExcluidas?.size
      ? historialCompleto.filter(m => !bancasExcluidas.has(m.bancaOrigenId))
      : historialCompleto;
    const anterior = flujoComparable(movimientos, historial, p.anterior, criterio);
    const anteriorHastaFecha = mismoRango(p.anterior, p.anteriorHastaFecha) ? anterior : flujoComparable(movimientos, historial, p.anteriorHastaFecha, criterio);
    // Hace un año solo se compara si hay historial de esa época y si no es el mismo tramo que el período anterior (caso 1A).
    const hayAnioPasado = historialComparable(historial, p.anioPasado) && !mismoTramo(p.anioPasado, p.anterior);
    const nombres = new Map(cuentas.map(c => [c.id, c.nombre]));
    const esCuentaOculta: (id: string) => boolean = () => ocultarCantidades;
    const fmt = (monto: number, moneda = 'USD'): string => (ocultarCantidades ? MONTO_OCULTO : formatearMonto(monto, moneda));
    const fmtCuenta = (id: string, monto: number, moneda = 'USD'): string => (esCuentaOculta(id) ? MONTO_OCULTO : formatearMonto(monto, moneda));
    return {
      bancas: filtrarCuentasEstadisticas(soloCuentasActivas(cuentas), idsCuentas ?? []), bancasConArchivadas: cuentas,
      seleccion, enlace: { periodo: seleccion, ...enlaceExtra },
      hoy: hoy.toISOString().slice(0, 10), rango: p.rango, rangoAnterior: p.anterior, rangoAnteriorHastaFecha: p.anteriorHastaFecha, rangoAnioPasado: p.anioPasado,
      dias: diasEnRango(p.rango), diasPromedio: diasParaPromedio(p.rango, hoy.toISOString().slice(0, 10)),
      cuentasElegidas: idsCuentas ?? [], tituloPeriodo: p.titulo,
      actual: prepararFlujo(movimientos, p.rango, criterio),
      anterior,
      anteriorHastaFecha,
      anioPasado: hayAnioPasado ? prepararFlujo(movimientos, p.anioPasado, criterio) : null,
      indiceCategorias, errorCategorias, tasaBinance, cargandoTasas,
      ocultar: ocultarCantidades,
      fmt,
      fmtCuenta,
      fmtCuentas: (ids, monto, moneda = 'USD') => (ids.length === 1 ? fmtCuenta(ids[0], monto, moneda) : fmt(monto, moneda)),
      esCuentaOculta,
      nombreCuenta: id => nombres.get(id) ?? 'Cuenta archivada u oculta',
    };
  }, [seleccion, hoy, movimientos, historialCompleto, usarCriterio, cuentas, idsCuentas, enlaceExtra, indiceCategorias, errorCategorias, tasaBinance, cargandoTasas, ocultarCantidades]);
}
