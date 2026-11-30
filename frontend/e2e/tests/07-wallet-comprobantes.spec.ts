import { expect, test } from '../fixtures/test';
import { abrir, archivoFoto } from '../support/app';

test('la Wallet deja adjuntar descripción y fotos al crear un gasto', async ({ env: { context, page, api } }) => {
  const banca = {
    id: '00000000-0000-4000-8000-000000000001', nombre: 'Caja de prueba',
    saldo: 100, moneda: 'USD', tipo: 'efectivo', descripcion: '', archivada: false, puedeEditar: true,
  };
  await context.route('**/api/cochinito/bancas*', route => route.fulfill({ json: { bancas: [banca] } }));
  const categoria = { id: '00000000-0000-4000-8000-000000000002', nombre: 'Insumos', tipo: 'EGRESO', color: '#123456', padreId: null, activo: true };
  await context.route('**/api/cochinito/categorias', route => route.fulfill({ json: { categorias: [categoria] } }));
  await context.route('**/api/cochinito/movimientos', route => {
    if (route.request().method() !== 'POST') return route.fallback();
    const datos = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: { movimiento: { id: 'movimiento-de-prueba', ...datos } } });
  });

  await abrir(page, '/wallet');
  await page.getByRole('button', { name: 'Crear un registro o una transferencia' }).click();
  await page.getByRole('menuitem', { name: 'Nuevo registro' }).click();
  const modal = page.getByRole('dialog', { name: 'Nuevo registro' });
  const detalles = modal.getByRole('button', { name: 'Descripción y comprobantes' });
  await expect(detalles).toBeVisible();
  await modal.getByRole('tab', { name: 'Ingreso' }).click();
  await expect(detalles).toBeVisible();
  await modal.getByRole('tab', { name: 'Transferencia' }).click();
  await expect(detalles).toBeVisible();
  await modal.getByRole('tab', { name: 'Gasto' }).click();
  await modal.getByRole('button', { name: 'Cuenta', exact: true }).click();
  await page.getByRole('dialog', { name: 'Elegir cuenta o caja' }).getByText('Caja de prueba', { exact: true }).click();
  await modal.getByRole('button', { name: '5', exact: true }).click();
  await modal.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(modal.getByRole('alert')).toHaveText('Selecciona una categoría para guardar el movimiento.');
  await modal.getByRole('button', { name: 'Selecciona la categoría' }).click();
  await modal.getByRole('button', { name: 'Insumos', exact: true }).click();
  await detalles.click();
  const descripcion = modal.getByRole('textbox', { name: /Descripción/ });
  await descripcion.fill('Gasto con dos comprobantes');
  await modal.locator('input[type=file][multiple]').setInputFiles([archivoFoto('primera.png'), archivoFoto('segunda.png')]);
  await expect(modal.getByAltText('Foto 2', { exact: true })).toBeVisible();
  await modal.getByRole('button', { name: 'Volver a la calculadora' }).click();
  await detalles.click();
  await expect(descripcion).toHaveValue('Gasto con dos comprobantes');
  await expect(modal.getByAltText('Foto 2', { exact: true })).toBeVisible();
  const guardado = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/api/cochinito/movimientos'));
  await modal.getByRole('button', { name: 'Guardar', exact: true }).click();
  expect((await guardado).postDataJSON()).toMatchObject({
    tipo: 'egreso',
    monto: 5,
    categoriaId: categoria.id,
    descripcion: 'Gasto con dos comprobantes',
    comprobantes: [
      'https://almacenamiento.e2e.test/comprobantes/foto-1.jpg',
      'https://almacenamiento.e2e.test/comprobantes/foto-2.jpg',
    ],
  });
  expect(api.contar('POST', /\/api\/uploads\/comprobantes$/)).toBe(2);

  await expect(modal).toBeHidden();
  await page.getByRole('button', { name: 'Crear un registro o una transferencia' }).click();
  await page.getByRole('menuitem', { name: 'Nuevo registro' }).click();
  await expect(modal.getByRole('button', { name: 'Selecciona la categoría' })).toBeVisible();
});
