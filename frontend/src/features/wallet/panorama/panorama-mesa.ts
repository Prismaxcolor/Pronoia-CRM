/** Mesa de cambio para el Panorama (lógica pura, TOCA DINERO).
 *
 *  Saldo del cambista (`cambistas_saldos`, USD): positivo = el cambista NOS DEBE; negativo = LE DEBEMOS.
 *  OJO doble conteo: ese saldo YA incluye lo pendiente de cobro parcial de las transferencias (el CARGO es el bruto), así
 *  que NO se suma aparte "lo pendiente en tránsito". La banca "Caja Cambios" es una caja (va en cajas): aquí solo se
 *  muestra como información cuando tiene saldo y NUNCA entra en los totales de la mesa. */
import type { CambistaConSaldo } from '@shared/types/mesa-cambio.js';
import { NOMBRE_CAJA_CAMBIOS, UMBRAL_SALDO_USD } from './panorama-config';
import { normalizarCategoria } from './panorama-inventario';

export interface FilaCambista {
  id: string;
  nombre: string;
  /** Siempre positivo, en USD. */
  montoUsd: number;
}

export interface CajaCambiosInfo {
  nombre: string;
  saldo: number;
  moneda: string;
  archivada: boolean;
}

export interface ResumenMesa {
  nosDeben: readonly FilaCambista[];
  debemos: readonly FilaCambista[];
  totalNosDebenUsd: number;
  totalDebemosUsd: number;
  /** nos deben − debemos (con signo). Es el término "mesa de cambio" del patrimonio. */
  netoUsd: number;
  /** Solo si existe y tiene saldo; informativa (ya está dentro de cajas). */
  cajaCambios: CajaCambiosInfo | null;
}

interface BancaMinima {
  nombre: string;
  saldo: number;
  moneda: string;
  archivada?: boolean;
}

const aCentavos = (n: number): number => Math.round((n + Number.EPSILON) * 100);

const porMontoDesc = (a: FilaCambista, b: FilaCambista): number => b.montoUsd - a.montoUsd || a.nombre.localeCompare(b.nombre, 'es');

function sumar(filas: readonly FilaCambista[]): number {
  return filas.reduce((acc, f) => acc + aCentavos(f.montoUsd), 0);
}

export function buscarCajaCambios(bancas: readonly BancaMinima[] | null | undefined): CajaCambiosInfo | null {
  const objetivo = normalizarCategoria(NOMBRE_CAJA_CAMBIOS);
  const b = (bancas ?? []).find(x => normalizarCategoria(x.nombre) === objetivo);
  if (!b || !Number.isFinite(b.saldo) || Math.abs(b.saldo) < UMBRAL_SALDO_USD) return null;
  return { nombre: b.nombre, saldo: b.saldo, moneda: b.moneda, archivada: Boolean(b.archivada) };
}

export function resumirMesa(cambistas: readonly CambistaConSaldo[], bancas?: readonly BancaMinima[] | null): ResumenMesa {
  const nosDeben: FilaCambista[] = [];
  const debemos: FilaCambista[] = [];
  for (const c of cambistas) {
    if (!Number.isFinite(c.saldo) || Math.abs(c.saldo) < UMBRAL_SALDO_USD) continue;
    const fila = { id: c.id, nombre: c.nombre, montoUsd: Math.abs(aCentavos(c.saldo)) / 100 };
    (c.saldo > 0 ? nosDeben : debemos).push(fila);
  }
  nosDeben.sort(porMontoDesc);
  debemos.sort(porMontoDesc);
  const a = sumar(nosDeben);
  const d = sumar(debemos);
  return {
    nosDeben, debemos, totalNosDebenUsd: a / 100, totalDebemosUsd: d / 100, netoUsd: (a - d) / 100,
    cajaCambios: buscarCajaCambios(bancas),
  };
}
