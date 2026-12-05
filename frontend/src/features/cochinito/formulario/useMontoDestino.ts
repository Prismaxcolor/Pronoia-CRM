import { useCallback, useEffect, useRef, useState } from 'react';
import { obtenerTasa, type FuenteTasaKey } from '../../../services/tasa-service';
import { avisoDeTasa, montoDestinoSugerido, textoMontoDestino } from './movimiento-logica';

/** Fuentes de tasa para SUGERIR el monto destino de una transferencia entre monedas distintas (USD↔Bs). La tasa real del sistema, D-10. */
export const FUENTES_TASA: ReadonlyArray<{ key: FuenteTasaKey; label: string }> = [
  { key: 'bcv', label: 'BCV' },
  { key: 'binance', label: 'Binance' },
];

interface TasaCargada { valor: number; fecha: string }

export interface EstadoMontoDestino {
  tasaFuente: FuenteTasaKey;
  tasas: Partial<Record<FuenteTasaKey, number>>;
  /** Lo que muestra el campo "monto que llega": lo escrito a mano o la sugerencia. */
  texto: string;
  /** Número del campo (0 si está vacío o no es un número). */
  numero: number;
  /** Se descartó lo escrito a mano porque cambió el monto de origen: el campo volvió a la sugerencia. */
  recalculado: boolean;
  /** Tasa faltante o vieja (o sin fecha); null si está bien. */
  avisoTasa: string | null;
  elegirFuente: (fuente: FuenteTasaKey) => void;
  escribir: (texto: string) => void;
  /** Vuelve a la sugerencia (al cambiar de cuenta destino o de tipo). */
  reiniciar: () => void;
}

/** Pide cada tasa UNA vez mientras hace falta; un rechazo o una respuesta vacía se anota como fallo (y se reintenta al volver a necesitarla). */
function useTasas(necesarias: boolean) {
  const [tasas, setTasas] = useState<Partial<Record<FuenteTasaKey, TasaCargada>>>({});
  const [fallidas, setFallidas] = useState<ReadonlySet<FuenteTasaKey>>(new Set());
  const pedidas = useRef(new Set<FuenteTasaKey>());
  const cargadas = useRef(new Set<FuenteTasaKey>());

  useEffect(() => {
    if (!necesarias) return undefined;
    let vigente = true;
    const enCurso = pedidas.current;
    const fallo = (key: FuenteTasaKey) => {
      enCurso.delete(key);
      if (vigente) setFallidas(prev => new Set(prev).add(key));
    };
    FUENTES_TASA.forEach(({ key }) => {
      if (enCurso.has(key) || cargadas.current.has(key)) return;
      enCurso.add(key);
      obtenerTasa(key)
        .then(t => {
          if (!t) { fallo(key); return; }
          if (!vigente) return;
          cargadas.current.add(key);
          setTasas(prev => ({ ...prev, [key]: { valor: t.tasa, fecha: t.fecha } }));
        })
        .catch(() => fallo(key));
    });
    return () => { vigente = false; enCurso.clear(); };
  }, [necesarias]);

  return { tasas, fallidas };
}

/**
 * Monto destino y tasa de una transferencia entre monedas distintas. Mientras la persona no lo edite, el campo muestra la
 * sugerencia (derivada en cada render); al editarlo deja de recalcular, PERO si después cambia el monto de origen lo escrito
 * se descarta y vuelve la sugerencia (así no se guarda un destino desfasado). La tasa NO se guarda: solo el monto.
 */
export function useMontoDestino(monedasDistintas: boolean, monedaOrigen: string, monto: number): EstadoMontoDestino {
  const [tasaFuente, setTasaFuente] = useState<FuenteTasaKey>('bcv');
  const [editado, setEditado] = useState<{ texto: string; monto: number } | null>(null);
  const [ahora] = useState(() => new Date());
  const { tasas, fallidas } = useTasas(monedasDistintas);

  const tasa = tasas[tasaFuente];
  const sugerido = monedasDistintas ? montoDestinoSugerido(monedaOrigen, monto, tasa?.valor) : null;
  const tocado = editado !== null && editado.monto === monto;
  const texto = textoMontoDestino(tocado, editado?.texto ?? '', sugerido);

  const elegirFuente = useCallback((fuente: FuenteTasaKey) => { setTasaFuente(fuente); setEditado(null); }, []);
  const escribir = useCallback((nuevo: string) => setEditado({ texto: nuevo, monto }), [monto]);
  const reiniciar = useCallback(() => setEditado(null), []);

  return {
    tasaFuente,
    tasas: { bcv: tasas.bcv?.valor, binance: tasas.binance?.valor },
    texto,
    numero: parseFloat(texto) || 0,
    recalculado: editado !== null && !tocado,
    avisoTasa: monedasDistintas ? avisoDeTasa(tasa, fallidas.has(tasaFuente), ahora) : null,
    elegirFuente,
    escribir,
    reiniciar,
  };
}
