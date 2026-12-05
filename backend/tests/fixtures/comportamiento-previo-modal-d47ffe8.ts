/**
 * COMPORTAMIENTO PREVIO (HEAD d47ffe8) del modal "Nuevo movimiento": copia LITERAL de las fórmulas que tenía
 * frontend/src/features/cochinito/CrearMovimientoModal.tsx antes del rediseño de la Wallet espejo. Sirve de referencia
 * independiente para las pruebas de caracterización: NO se actualiza con el código nuevo. Un test comprueba que estos
 * fragmentos siguen existiendo tal cual en `git show d47ffe8:...` (si git está disponible).
 */

/** CrearMovimientoModal.tsx:147-154 (HEAD d47ffe8): monto destino sugerido y el texto que mostraba el campo. */
export function montoDestinoPrevio(
  monedasDistintas: boolean, monedaOrigen: string, montoNum: number, tasaElegida: number | undefined,
  montoDestinoTocado: boolean, montoDestino: string,
): { montoDestinoMostrado: string; montoDestinoNum: number } {
  const montoDestinoSugerido = monedasDistintas && tasaElegida && montoNum
    ? (monedaOrigen === 'USD' ? montoNum * tasaElegida : montoNum / tasaElegida)
    : null;
  const montoDestinoMostrado = montoDestinoTocado
    ? montoDestino
    : (montoDestinoSugerido != null ? montoDestinoSugerido.toFixed(2) : '');
  const montoDestinoNum = parseFloat(montoDestinoMostrado) || 0;
  return { montoDestinoMostrado, montoDestinoNum };
}

export interface EntradaPayloadPrevio {
  tipo: 'ingreso' | 'egreso' | 'transferencia';
  bancaId: string;
  bancaDestinoId: string;
  montoNum: number;
  monedasDistintas: boolean;
  montoDestinoNum: number;
  moneda: string;
  descripcion: string;
  referencia: string;
  fecha: string;
  registradoPor: string;
  entidadId: string;
  comprobantesUrls: string[];
  categoriaId: string | null;
  comisionOfrecida: boolean;
  llevaComision: boolean;
  idIntento: string;
}

/** CrearMovimientoModal.tsx:191-208 (HEAD d47ffe8): cuerpo enviado a registrarMovimiento. */
export function payloadPrevio(e: EntradaPayloadPrevio) {
  return {
    tipo: e.tipo,
    bancaId: e.bancaId,
    bancaDestinoId: e.tipo === 'transferencia' ? e.bancaDestinoId : null,
    monto: e.montoNum,
    montoDestino: e.monedasDistintas ? e.montoDestinoNum : null,
    moneda: e.moneda,
    descripcion: e.descripcion.trim(),
    referencia: e.referencia.trim(),
    fecha: e.fecha,
    registradoPor: e.registradoPor,
    proveedorId: e.tipo === 'egreso' ? e.entidadId || null : null,
    clienteId: e.tipo === 'ingreso' ? e.entidadId || null : null,
    comprobantes: e.comprobantesUrls,
    categoriaId: e.categoriaId,
    ...(e.comisionOfrecida ? { llevaComision: e.llevaComision === true } : {}),
    clientRequestId: e.idIntento,
  };
}

/** Fragmentos que deben seguir apareciendo en el modal de HEAD d47ffe8 (para que esta copia no se desvíe sin avisar). */
export const FRAGMENTOS_DE_HEAD: readonly string[] = [
  "(bancaActual!.moneda === 'USD' ? montoNum * tasaElegida : montoNum / tasaElegida)",
  'montoDestinoSugerido.toFixed(2)',
  "bancaDestinoId: tipo === 'transferencia' ? bancaDestinoId : null,",
  'descripcion: descripcion.trim(),',
  "proveedorId: tipo === 'egreso' ? entidadId || null : null,",
  "clienteId: tipo === 'ingreso' ? entidadId || null : null,",
  '...(comisionOfrecida ? { llevaComision: llevaDeOpcion(opcionComision) === true } : {}),',
];
