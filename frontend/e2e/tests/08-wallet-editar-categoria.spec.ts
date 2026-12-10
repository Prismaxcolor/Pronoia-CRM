import { expect, test } from '../fixtures/test';
import { abrir } from '../support/app';

test('permite cambiar la categoría desde la edición sin perder el concepto en curso', async ({ env: { context, page } }) => {
  const banca = {
    id: '00000000-0000-4000-8000-000000000001', nombre: 'Caja de prueba',
    saldo: 100, moneda: 'USD', tipo: 'efectivo', descripcion: '', archivada: false, puedeEditar: true,
  };
  const categorias = [
    { id: '00000000-0000-4000-8000-000000000002', nombre: 'Insumos', tipo: 'EGRESO', color: '#123456', padreId: null, activo: true },
    { id: '00000000-0000-4000-8000-000000000003', nombre: 'Mantenimiento', tipo: 'EGRESO', color: '#654321', padreId: null, activo: true },
  ];
  const movimiento = {
    id: '00000000-0000-4000-8000-000000000004', tipo: 'egreso', monto: 5, moneda: 'USD',
    bancaOrigenId: banca.id, descripcion: 'Concepto anterior', referencia: '', fecha: '2026-11-30',
    creadoEn: '2026-11-30T12:00:00Z', comprobantes: [], categoriaId: categorias[0].id, anulado: false,
  };
  await context.route('**/api/cochinito/bancas*', route => route.fulfill({ json: { bancas: [banca] } }));
  await context.route('**/api/cochinito/categorias', route => route.fulfill({ json: { categorias } }));
  await context.route('**/api/cochinito/movimientos/' + movimiento.id, route => route.fulfill({
    json: { movimiento, bancaOrigenNombre: banca.nombre, registradoPorNombre: 'Usuario de prueba' },
  }));
  await context.route('**/api/cochinito/movimientos/' + movimiento.id + '/categoria', route => {
    expect(route.request().method()).toBe('PATCH');
    expect(route.request().postDataJSON()).toEqual({ categoriaId: categorias[1].id });
    movimiento.categoriaId = categorias[1].id;
    return route.fulfill({ json: { ok: true, categoriaId: movimiento.categoriaId } });
  });

  await abrir(page, '/cochinito/movimientos/' + movimiento.id);
  await page.getByRole('button', { name: 'Editar', exact: true }).click();
  const editor = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Editar egreso' }) });
  await editor.locator('textarea').fill('Concepto en curso');
  await editor.getByRole('button', { name: 'Cambiar categoría' }).click();
  const categoriasModal = page.getByRole('dialog', { name: 'Cambiar categoría', exact: true });
  await categoriasModal.getByRole('button', { name: 'Cambiar', exact: true }).click();
  await page.getByRole('button', { name: 'Mantenimiento', exact: true }).click();
  await categoriasModal.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(editor.getByText('Categoría guardada')).toBeVisible();
  await expect(editor.locator('textarea')).toHaveValue('Concepto en curso');
});
