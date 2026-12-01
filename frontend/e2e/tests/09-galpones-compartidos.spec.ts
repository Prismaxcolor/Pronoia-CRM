import { expect, test } from '../fixtures/test';
import { abrir } from '../support/app';

const id = 'b2341432-dfaa-4ace-8947-dff9a7f5b815';

test('muestra un galpón compartido pendiente en el inventario del dueño', async ({ env: { context, page } }) => {
  await context.route('**/api/galpones-administrados', route => route.fulfill({ status: 404 }));
  await context.route('**/api/galpones-compartidos', route => route.fulfill({
    json: { galpones: [{ id, nombre: 'Galpón de prueba', habilitado: false }] },
  }));

  await abrir(page, '/inventario-legacy?pestana=almacenes');
  const galpon = page.getByRole('listitem').filter({ hasText: 'Galpón de prueba' });
  await expect(galpon.getByRole('heading', { name: 'Galpón de prueba' })).toBeVisible();
  await expect(galpon.getByText('Pendiente de activación')).toBeVisible();
});

test('Jesús entra a ALCOVEN con otra sesión y su panel azul rey', async ({ env: { context, page } }) => {
  await context.route('**/api/galpones-administrados', route => route.fulfill({ status: 404 }));
  await context.route('**/api/galpones-compartidos', route => route.fulfill({
    json: { galpones: [{ id, nombre: 'ALCOVEN', habilitado: true, gerentes: [] }] },
  }));
  await context.route(`**/api/galpones-compartidos/${id}/sesion`, route => route.fulfill({ json: { token: 'alcoven-sintetico' } }));
  await abrir(page, '/inventario-legacy?pestana=almacenes');
  const tokenPrincipal = await page.evaluate(() => localStorage.getItem('pronoia_token'));
  await page.getByRole('button', { name: 'Entrar como dueño' }).click();
  await expect(page).toHaveURL(new RegExp(`/galpones/alcoven/${id}`));
  const operacion = page.getByRole('region', { name: 'Operación activa' });
  await expect(operacion.getByText('ALCOVEN', { exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-operacion', 'alcoven');
  await expect(operacion).toHaveCSS('background-color', 'rgb(36, 73, 197)');
  expect(await page.evaluate(key => ({
    principal: localStorage.getItem('pronoia_token'),
    galpon: sessionStorage.getItem(key),
  }), `galpon:${id}:pronoia_token`)).toEqual({ principal: tokenPrincipal, galpon: 'alcoven-sintetico' });
});

test('el gerente se autentica solo contra ALCOVEN', async ({ env: { context, page } }) => {
  const loginPrincipal: string[] = [];
  await context.route('**/api/auth/login', route => {
    loginPrincipal.push(route.request().url());
    return route.fulfill({ status: 401 });
  });
  await context.route(`**/api/galpones-compartidos/${id}/login`, route => {
    expect(route.request().postDataJSON()).toEqual({ email: 'gerente@e2e.test', password: 'gerente-sintetico' });
    return route.fulfill({ json: { token: 'gerente-alcoven-sintetico' } });
  });
  await abrir(page, `/galpones/alcoven/${id}`);
  await page.locator('#login-email').fill('gerente@e2e.test');
  await page.locator('#login-password').fill('gerente-sintetico');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Operación activa' })).toContainText('ALCOVEN');
  expect(loginPrincipal).toEqual([]);
});
