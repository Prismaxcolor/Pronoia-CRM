import { expect, test } from '../fixtures/test';
import { abrir } from '../support/app';

test('muestra un galpón compartido pendiente en el inventario del dueño', async ({ env: { context, page } }) => {
  await context.route('**/api/galpones-administrados', route => route.fulfill({ status: 404 }));
  await context.route('**/api/galpones-compartidos', route => route.fulfill({
    json: { galpones: [{ id: 'b2341432-dfaa-4ace-8947-dff9a7f5b815', nombre: 'Galpón de prueba', habilitado: false }] },
  }));

  await abrir(page, '/inventario-legacy?pestana=almacenes');
  const galpon = page.getByRole('listitem').filter({ hasText: 'Galpón de prueba' });
  await expect(galpon.getByRole('heading', { name: 'Galpón de prueba' })).toBeVisible();
  await expect(galpon.getByText('Pendiente de activación')).toBeVisible();
});
