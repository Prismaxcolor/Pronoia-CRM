import { describe, it, expect } from 'vitest';
import { comprobantesCambiaron, imagenesEditables } from '../../frontend/src/features/cochinito/comprobantes-edicion';
import type { FotoLocal } from '../../frontend/src/lib/foto-picker';

const existente = (url: string): FotoLocal => ({ tipo: 'existente', url });
const nueva = (): FotoLocal => ({ tipo: 'nueva', file: new File(['x'], 'a.png', { type: 'image/png' }), preview: 'blob:x' });

describe('comprobantesCambiaron (edición de un movimiento de banca)', () => {
  it('sin tocar nada no hay cambio', () => {
    expect(comprobantesCambiaron(['a.jpg', 'b.jpg'], [existente('a.jpg'), existente('b.jpg')])).toBe(false);
    expect(comprobantesCambiaron([], [])).toBe(false);
  });

  it('agregar una imagen a un movimiento que no tenía es un cambio', () => {
    expect(comprobantesCambiaron([], [nueva()])).toBe(true);
  });

  it('quitar la única imagen es un cambio', () => {
    expect(comprobantesCambiaron(['a.jpg'], [])).toBe(true);
  });

  it('quitar una de varias es un cambio', () => {
    expect(comprobantesCambiaron(['a.jpg', 'b.jpg'], [existente('b.jpg')])).toBe(true);
  });

  it('reemplazar una imagen por otra nueva es un cambio', () => {
    expect(comprobantesCambiaron(['a.jpg'], [nueva()])).toBe(true);
  });

  it('conservar una y agregar otra es un cambio', () => {
    expect(comprobantesCambiaron(['a.jpg'], [existente('a.jpg'), nueva()])).toBe(true);
  });
});

describe('imagenesEditables (cuenta contraria oculta)', () => {
  const base = { bancaOrigenId: 'a', bancaDestinoId: null as string | null };

  it('un movimiento sin cuenta destino siempre permite cambiar imágenes', () => {
    expect(imagenesEditables({ tipo: 'egreso', ...base }, [])).toBe(true);
  });

  it('una transferencia con ambas cuentas visibles permite cambiar imágenes', () => {
    expect(imagenesEditables({ tipo: 'transferencia', bancaOrigenId: 'a', bancaDestinoId: 'b' }, ['a', 'b', 'c'])).toBe(true);
  });

  it('una transferencia con la cuenta destino oculta no permite cambiar imágenes', () => {
    expect(imagenesEditables({ tipo: 'transferencia', bancaOrigenId: 'a', bancaDestinoId: 'b' }, ['a'])).toBe(false);
  });

  it('una transferencia con la cuenta origen oculta no permite cambiar imágenes', () => {
    expect(imagenesEditables({ tipo: 'transferencia', bancaOrigenId: 'a', bancaDestinoId: 'b' }, ['b'])).toBe(false);
  });

  it('un movimiento con cuenta destino cuenta como transferencia aunque el tipo diga otra cosa', () => {
    expect(imagenesEditables({ tipo: 'egreso', bancaOrigenId: 'a', bancaDestinoId: 'b' }, ['a'])).toBe(false);
  });
});
