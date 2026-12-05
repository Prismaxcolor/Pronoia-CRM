import { useCallback, useEffect, useRef, useState } from 'react';
import type { ItemColaSinIdentificar } from '@shared/types/entidades-wallet.js';
import {
  asignarEntidades, esFalloEtiquetas, obtenerCola, posponerEnCola, quitarEntidades, type FalloEtiquetas,
} from '../../../services/entidades-wallet-service';
import { TAMANO_TANDA, anexarTanda, mensajeDeFallo, quitarItem, type DecisionTarjeta } from './bandeja-logica';

/** Cuánto dura el «Deshacer» tras decidir (diseño 3.4). */
export const ESPERA_DESHACER_MS = 5000;

export interface AccionReciente { movimientoId: string; texto: string; puedeDeshacer: boolean }

interface Estado {
  items: ItemColaSinIdentificar[];
  total: number;
  cargando: boolean;
  cargandoMas: boolean;
  fallo: FalloEtiquetas | null;
}

const INICIAL: Estado = { items: [], total: 0, cargando: true, cargandoMas: false, fallo: null };

/**
 * Bandeja «Sin identificar»: tandas de 10 tarjetas, decidir (persona, «No aplica» u omitir) y deshacer durante 5 s. Solo mueve
 * etiquetas: jamás dinero. «Deshacer» deja el movimiento sin persona, pero NO retira el voto de aprendizaje que la decisión ya
 * sumó (el servidor no ofrece retirarlo sin cambiar su contrato): una corrección posterior lo compensa. Un fallo en una tarjeta no saca la tarjeta de la lista (el error se muestra en ella).
 */
export function useBandeja() {
  const [estado, setEstado] = useState<Estado>(INICIAL);
  const [ocupados, setOcupados] = useState<ReadonlySet<string>>(new Set());
  const [errores, setErrores] = useState<ReadonlyMap<string, string>>(new Map());
  const [reciente, setReciente] = useState<AccionReciente | null>(null);
  const [intento, setIntento] = useState(0);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let vigente = true;
    obtenerCola({ limite: TAMANO_TANDA }).then(r => {
      if (!vigente) return;
      setEstado(esFalloEtiquetas(r)
        ? { ...INICIAL, cargando: false, fallo: r }
        : { items: r.items, total: r.total, cargando: false, cargandoMas: false, fallo: null });
    });
    return () => { vigente = false; };
  }, [intento]);

  useEffect(() => () => { if (temporizador.current) clearTimeout(temporizador.current); }, []);

  const recargar = useCallback(() => { setEstado(INICIAL); setIntento(n => n + 1); }, []);

  const cargarMas = useCallback(async () => {
    setEstado(e => ({ ...e, cargandoMas: true }));
    const r = await obtenerCola({ limite: TAMANO_TANDA, desplazamiento: estado.items.length });
    setEstado(e => (esFalloEtiquetas(r) ? { ...e, cargandoMas: false, fallo: e.items.length === 0 ? r : null } : { ...e, items: anexarTanda(e.items, r.items), total: r.total, cargandoMas: false }));
  }, [estado.items.length]);

  const anunciar = useCallback((a: AccionReciente) => {
    if (temporizador.current) clearTimeout(temporizador.current);
    setReciente(a);
    temporizador.current = setTimeout(() => setReciente(null), ESPERA_DESHACER_MS);
  }, []);

  const marcar = (id: string, ocupado: boolean) => setOcupados(s => { const n = new Set(s); if (ocupado) n.add(id); else n.delete(id); return n; });
  const fijarError = (id: string, mensaje: string | null) => setErrores(m => { const n = new Map(m); if (mensaje) n.set(id, mensaje); else n.delete(id); return n; });

  const decidir = useCallback(async (item: ItemColaSinIdentificar, decision: DecisionTarjeta) => {
    const id = item.movimiento.id;
    marcar(id, true);
    fijarError(id, null);
    const r = decision.tipo === 'omitir'
      ? await posponerEnCola(id)
      : await asignarEntidades(id, decision.tipo === 'no_aplica' ? { principal: { noAplica: true } } : { principal: { entidadId: decision.entidadId } });
    marcar(id, false);
    if (esFalloEtiquetas(r)) { fijarError(id, mensajeDeFallo(r.status, r.error)); return; }
    setEstado(e => ({ ...e, items: quitarItem(e.items, id), total: Math.max(0, e.total - 1) }));
    const texto = decision.tipo === 'persona' ? `Asignado a ${decision.nombre}.` : decision.tipo === 'no_aplica' ? 'Marcado como «No aplica».' : 'Omitido por ahora.';
    anunciar({ movimientoId: id, texto, puedeDeshacer: decision.tipo !== 'omitir' });
  }, [anunciar]);

  const deshacer = useCallback(async () => {
    if (!reciente?.puedeDeshacer) return;
    const { movimientoId } = reciente;
    setReciente(null);
    const r = await quitarEntidades(movimientoId);
    if (esFalloEtiquetas(r)) { anunciar({ movimientoId, texto: mensajeDeFallo(r.status, r.error), puedeDeshacer: false }); return; }
    setIntento(n => n + 1);
  }, [reciente, anunciar]);

  return { ...estado, ocupados, errores, reciente, recargar, cargarMas, decidir, deshacer };
}
