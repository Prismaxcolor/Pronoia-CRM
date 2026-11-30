import { useEffect, useRef, useState } from 'react';
import { obtenerSaldoHistorico } from '../../../services/saldo-historico-service';
import type { SaldoHistorico } from '@shared/types/saldo-historico.js';
import type { Granularidad } from '../wallet-periodos';
import { MAX_TRAMOS_SALDO, indexarSaldos, rangoSaldoLista, tramosDeRango, type IndiceSaldo } from './registros-saldo-grupo';

interface Cargado { clave: string; desde: string; refresco: unknown }

/**
 * Saldo histórico para las cabeceras de grupo (REG-11 / REG-61): UNA carga por rango (en tramos de 367 días si hace falta),
 * independiente de la lista. Si falla o el rango es demasiado largo devuelve null y la cabecera queda solo con el ∑.
 * No vuelve a pedir si el rango nuevo cabe dentro del ya cargado (p. ej. al teclear en el buscador).
 * `refrescar` cambia cuando se recargan los movimientos.
 */
export function useSaldoGrupos(clavesGrupos: readonly string[], granularidad: Granularidad, hoy: string, cuentasIds: readonly string[], refrescar: unknown): IndiceSaldo | null {
  const [estado, setEstado] = useState<{ clave: string; indice: IndiceSaldo | null }>({ clave: '', indice: null });
  const cargado = useRef<Cargado | null>(null);
  const masAntiguo = clavesGrupos.length > 0 ? clavesGrupos.reduce((a, b) => (b < a ? b : a)) : '';
  const cuentasClave = cuentasIds.join(',');
  const claveBase = `${hoy}|${cuentasClave}|${granularidad}`;

  useEffect(() => {
    const rango = rangoSaldoLista(masAntiguo ? [masAntiguo] : [], granularidad, hoy);
    if (!rango) return;
    const previo = cargado.current;
    if (previo && previo.clave === claveBase && previo.refresco === refrescar && previo.desde <= rango.desde) return;
    const tramos = tramosDeRango(rango.desde, rango.hasta);
    if (tramos.length === 0 || tramos.length > MAX_TRAMOS_SALDO) return; // rango demasiado largo: no se pide; los grupos sin dato muestran "—"
    let vigente = true;
    const bancas = cuentasClave ? cuentasClave.split(',') : undefined;
    void Promise.all(tramos.map(t => obtenerSaldoHistorico({ desde: t.desde, hasta: t.hasta, bancas }))).then(resultados => {
      if (!vigente) return;
      const series = resultados.filter((r): r is SaldoHistorico => !('error' in r));
      if (series.length !== resultados.length) { cargado.current = null; setEstado({ clave: claveBase, indice: null }); return; }
      cargado.current = { clave: claveBase, desde: rango.desde, refresco: refrescar };
      setEstado({ clave: claveBase, indice: indexarSaldos(series) });
    });
    return () => { vigente = false; };
  }, [masAntiguo, granularidad, hoy, cuentasClave, claveBase, refrescar]);

  // Lo cargado para otras cuentas u otro día nunca se muestra con las cuentas actuales.
  return estado.clave === claveBase ? estado.indice : null;
}
