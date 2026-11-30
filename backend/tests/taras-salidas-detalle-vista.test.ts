import { describe, it, expect } from 'vitest';
import type { SalidaTransformacion } from '../../shared/types/index';
import { describirTarasRenglon } from '../../frontend/src/lib/taras-salidas';

const fmt = (n: number) => n.toFixed(2);
const salida = (parcial: Partial<SalidaTransformacion>): SalidaTransformacion => ({
  id: 's1', productoId: 'p', nombreProducto: 'P', loteDestinoId: null, nombreLoteDestino: null,
  almacenId: null, nombreAlmacen: null, pesoBruto: 10, tara: 1.7, pesoNeto: 8.3, fotos: [], ...parcial,
});
const desglose = [
  { tipo: 'tabla' as const, taraId: 't1', nombre: 'Saca', cantidad: 2, kg: 1.2 },
  { tipo: 'manual' as const, nombre: 'Manual', kg: 0.5 },
];

describe('describirTarasRenglon', () => {
  it('devuelve null para salidas completadas con una sola tara (sin desglose)', () => {
    expect(describirTarasRenglon([salida({})], ['s1'], fmt)).toBeNull();
    expect(describirTarasRenglon([salida({ tarasDetalle: [] })], ['s1'], fmt)).toBeNull();
  });

  it('describe varias taras de una salida', () => {
    expect(describirTarasRenglon([salida({ tarasDetalle: desglose })], ['s1'], fmt)).toBe('Saca ×2 = 1.20 kg · Manual = 0.50 kg');
  });

  it('ignora un desglose que ya no cuadra con la tara (salida editada después)', () => {
    expect(describirTarasRenglon([salida({ tara: 3, tarasDetalle: desglose })], ['s1'], fmt)).toBeNull();
  });

  it('con varias pesadas con desglose las numera, y solo toma las del renglón', () => {
    const r = describirTarasRenglon(
      [salida({ id: 'a', tarasDetalle: desglose }), salida({ id: 'b', tarasDetalle: desglose }), salida({ id: 'c', tarasDetalle: desglose })],
      ['a', 'b'],
      fmt,
    );
    expect(r).toBe('Pesada 1: Saca ×2 = 1.20 kg · Manual = 0.50 kg | Pesada 2: Saca ×2 = 1.20 kg · Manual = 0.50 kg');
  });
});
