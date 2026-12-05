import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { montoDestinoSugerido, payloadMovimiento, textoMontoDestino, type DatosEnvio } from '../../frontend/src/features/cochinito/formulario/movimiento-logica';
import {
  FRAGMENTOS_DE_HEAD, montoDestinoPrevio, payloadPrevio, type EntradaPayloadPrevio,
} from './fixtures/comportamiento-previo-modal-d47ffe8';

/**
 * Pruebas de CARACTERIZACIÓN: las funciones nuevas del modal "+" dan lo mismo que el código ANTERIOR (HEAD d47ffe8),
 * copiado literalmente en el fixture comportamiento-previo-modal-d47ffe8.ts, sobre una malla amplia de entradas.
 */

describe('el fixture sigue siendo fiel al modal de HEAD d47ffe8', () => {
  it('cada fragmento copiado existe tal cual en git show d47ffe8', () => {
    let fuente: string;
    try {
      fuente = execFileSync('git', ['show', 'd47ffe8:frontend/src/features/cochinito/CrearMovimientoModal.tsx'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return; // sin git o sin ese commit: no se puede cotejar (el resto de pruebas siguen valiendo)
    }
    for (const f of FRAGMENTOS_DE_HEAD) expect(fuente).toContain(f);
  });
});

const MONEDAS = ['USD', 'VES'];
const MONTOS = [0, 0.01, 0.1, 0.29, 0.99, 1, 10.05, 33.33, 99.99, 100, 1234.56, 50000.5, 999999999999.99];
const TASAS = [undefined, 0.01, 0.5, 3, 36.5, 41.234567, 3621581.95047];

describe('monto destino: lo nuevo = lo previo', () => {
  it('sin editar: sugerencia a 2 decimales, en toda la malla (moneda × monto × tasa)', () => {
    for (const moneda of MONEDAS) for (const monto of MONTOS) for (const tasa of TASAS) {
      const previo = montoDestinoPrevio(true, moneda, monto, tasa, false, '');
      const texto = textoMontoDestino(false, '', montoDestinoSugerido(moneda, monto, tasa));
      expect(texto, `${moneda} ${monto} ${tasa}`).toBe(previo.montoDestinoMostrado);
      expect(parseFloat(texto) || 0).toBe(previo.montoDestinoNum);
    }
  });

  it('editado a mano: se usa lo escrito, sea cual sea la sugerencia', () => {
    for (const escrito of ['', '3650', '3650.5', '0', 'abc', '12.345']) for (const tasa of TASAS) {
      const previo = montoDestinoPrevio(true, 'USD', 100, tasa, true, escrito);
      const texto = textoMontoDestino(true, escrito, montoDestinoSugerido('USD', 100, tasa));
      expect(texto).toBe(previo.montoDestinoMostrado);
      expect(parseFloat(texto) || 0).toBe(previo.montoDestinoNum);
    }
  });

  it('DIFERENCIA ADREDE: una tasa inválida (negativa, NaN, infinita) ya no sugiere nada; antes daba un monto absurdo', () => {
    for (const tasa of [-36.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(montoDestinoSugerido('USD', 100, tasa)).toBeNull();
    }
    // Referencia del comportamiento previo con una tasa negativa: sugería un monto negativo.
    expect(montoDestinoPrevio(true, 'USD', 100, -36.5, false, '').montoDestinoMostrado).toBe('-3650.00');
  });
});

describe('payload: lo nuevo = lo previo', () => {
  const tipos: Array<DatosEnvio['tipo']> = ['ingreso', 'egreso', 'transferencia'];
  const base: EntradaPayloadPrevio = {
    tipo: 'egreso', bancaId: 'b1', bancaDestinoId: 'b2', montoNum: 100.5, monedasDistintas: false, montoDestinoNum: 0, moneda: 'USD',
    descripcion: '', referencia: '', fecha: '2026-11-20', registradoPor: 'u1', entidadId: '', comprobantesUrls: [], categoriaId: null,
    comisionOfrecida: false, llevaComision: false, idIntento: 'id-1',
  };

  const nuevo = (e: EntradaPayloadPrevio) => payloadMovimiento({
    tipo: e.tipo, bancaId: e.bancaId, bancaDestinoId: e.bancaDestinoId, monto: e.montoNum,
    montoDestino: e.monedasDistintas ? e.montoDestinoNum : null, moneda: e.moneda, descripcion: e.descripcion, referencia: e.referencia,
    fecha: e.fecha, registradoPor: e.registradoPor, entidadId: e.entidadId, comprobantes: e.comprobantesUrls, categoriaId: e.categoriaId,
    llevaComision: e.comisionOfrecida ? e.llevaComision === true : undefined, clientRequestId: e.idIntento,
  });

  it('idéntico en toda la malla: tipo × atribución × comisión × distintas monedas × textos con espacios', () => {
    for (const tipo of tipos) for (const entidadId of ['', 'e1']) for (const comisionOfrecida of [false, true]) {
      for (const llevaComision of [false, true]) for (const monedasDistintas of [false, true]) {
        for (const [descripcion, referencia] of [['', ''], ['  pago  ', ' R-1 '], ['x', '\t']]) {
          const e: EntradaPayloadPrevio = {
            ...base, tipo, entidadId, comisionOfrecida, llevaComision, monedasDistintas, montoDestinoNum: 3650.25, descripcion, referencia,
            comprobantesUrls: entidadId ? ['https://x/1.jpg', 'https://x/2.jpg'] : [], categoriaId: tipo === 'transferencia' ? null : 'c1',
          };
          expect(nuevo(e)).toEqual(payloadPrevio(e));
          expect(Object.keys(nuevo(e)).sort()).toEqual(Object.keys(payloadPrevio(e)).sort());
        }
      }
    }
  });

  it('la clave llevaComision está presente solo cuando se ofreció la pregunta (igual que antes)', () => {
    expect('llevaComision' in nuevo({ ...base, comisionOfrecida: false })).toBe(false);
    expect(nuevo({ ...base, comisionOfrecida: true, llevaComision: false })).toMatchObject({ llevaComision: false });
    expect(nuevo({ ...base, comisionOfrecida: true, llevaComision: true })).toMatchObject({ llevaComision: true });
  });
});
