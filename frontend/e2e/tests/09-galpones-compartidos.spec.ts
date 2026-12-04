import { expect, test } from '../fixtures/test';
import { USUARIOS } from '../fixtures/datos';
import { abrir, llenarCompraConFotos } from '../support/app';

const id = 'b2341432-dfaa-4ace-8947-dff9a7f5b815';

test('muestra un galpón compartido pendiente en Sucursal', async ({ env: { context, page } }) => {
  await context.route('**/api/galpones-administrados', route => route.fulfill({ status: 404 }));
  await context.route('**/api/galpones-compartidos', route => route.fulfill({
    json: { galpones: [{ id, nombre: 'Galpón de prueba', habilitado: false }] },
  }));

  await abrir(page, '/sucursal');
  await expect(page.getByRole('heading', { name: 'Sucursal', exact: true })).toBeVisible();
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
  await context.route('**/api/auth/me', route => route.fulfill({ json: { usuario: {
    ...USUARIOS.superadmin,
    puedeVolverAlPanelGeneral: route.request().headers().authorization === 'Bearer alcoven-sintetico',
  } } }));
  await abrir(page, '/sucursal');
  const tokenPrincipal = await page.evaluate(() => localStorage.getItem('pronoia_token'));
  await page.getByRole('button', { name: 'Abrir panel' }).click();
  await expect(page).toHaveURL(new RegExp(`/galpones/alcoven/${id}`));
  const operacion = page.getByRole('region', { name: 'Operación activa' });
  await expect(operacion.getByRole('img', { name: 'ALCOVEN' })).toHaveAttribute('src', '/isotipo-alcoven-transparente.png');
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon-alcoven-transparente.png');
  await expect(page.getByRole('heading', { name: 'ALCOVEN', exact: true }).getByRole('img')).toHaveAttribute('src', /logo-alcoven/);
  await expect(operacion.getByRole('link', { name: 'Volver al panel general' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-operacion', 'alcoven');
  await expect(operacion).toHaveCSS('background-color', 'rgb(36, 73, 197)');
  await expect(page.getByRole('heading', { name: 'ALCOVEN', exact: true })).toBeAttached();
  await expect(page.getByRole('link', { name: 'Despachos', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Sucursal', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Packing list', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Exportaciones', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Wallet', exact: true })).toHaveAttribute('href', new RegExp('/wallet$'));
  expect(await page.evaluate(key => ({
    principal: localStorage.getItem('pronoia_token'),
    galpon: localStorage.getItem(key),
  }), `galpon:${id}:pronoia_token`)).toEqual({ principal: tokenPrincipal, galpon: 'alcoven-sintetico' });

  await context.route('**/api/almacenes', route => route.fulfill({ json: { almacenes: [{
    id, nombre: 'Roosvelt', activo: true, esPredeterminado: true, fotos: [], createdAt: '2026-12-01T00:00:00Z',
  }] } }));
  await abrir(page, `/galpones/alcoven/${id}/inventario-legacy?pestana=almacenes`);
  await expect(page.getByRole('heading', { name: 'Roosvelt' })).toBeVisible();
  await expect(page.getByText('Todos los pesajes de ALCOVEN se registran en Roosvelt.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nuevo almacén' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Editar Roosvelt' })).toHaveCount(0);
});

test('integra el selector con las acciones y compara compras por operación', async ({ env: { context, page } }) => {
  await context.route('**/api/galpones-compartidos', route => route.fulfill({
    json: { galpones: [{ id, nombre: 'ALCOVEN', habilitado: true, gerentes: [] }] },
  }));
  await context.route(`**/api/galpones-compartidos/${id}/sesion`, route => route.fulfill({ json: { token: 'alcoven-informe' } }));
  await context.route(/\/api\/facturas-compra(?:\?|$)/, route => {
    const alcoven = route.request().headers().authorization === 'Bearer alcoven-informe';
    return route.fulfill({ json: { facturas: [{
      id: alcoven ? 'alcoven-factura' : 'principal-factura',
      codigo: alcoven ? 'C-0091' : 'C-0861',
      nombreEntidad: alcoven ? 'Proveedor ALCOVEN' : 'Proveedor Pronoia',
      items: [], total: alcoven ? 25 : 150, montoPagado: 0, estado: 'emitida', createdAt: '2026-11-30T12:00:00Z',
    }] } });
  });
  await abrir(page, '/');
  const fila = page.getByRole('link', { name: 'Registrar transformación' }).locator('..');
  await expect(fila.getByRole('combobox', { name: 'Operación del informe' })).toBeVisible();
  await abrir(page, '/compras');
  const cabecera = page.locator('main header').filter({ has: page.getByRole('heading', { name: 'Compras', exact: true }) });
  const filtro = cabecera.getByRole('combobox', { name: 'Operación del informe' });
  await expect(filtro).toHaveValue('pronoia');
  await filtro.selectOption('alcoven');
  await expect(page.getByText('C-0091', { exact: true })).toBeVisible();
  await expect(page.getByText('C-0861', { exact: true })).toHaveCount(0);
  await filtro.selectOption('consolidado');
  await expect(page.getByText('175 USD', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('C-0091', { exact: true })).toBeVisible();
  await expect(page.getByText('C-0861', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(sessionStorage).some(k => k.endsWith(':pronoia_token')))).toBe(false);
});

test('el gerente entra a ALCOVEN sin franja superior y crea una cuenta sin grupo de Telegram', async ({ env: { context, page } }) => {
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
  await context.route('**/api/auth/me', route => route.fulfill({ json: { usuario: {
    ...USUARIOS.superadmin, puedeVolverAlPanelGeneral: false,
  } } }));
  await page.locator('#login-email').fill('gerente@e2e.test');
  await page.locator('#login-password').fill('gerente-sintetico');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Abrir menú' })).toBeVisible();
  await expect(page.locator('header').getByRole('img', { name: 'ALCOVEN' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Operación activa' })).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('aside').getByRole('img', { name: 'ALCOVEN' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Operación activa' })).toHaveCount(0);
  expect(loginPrincipal).toEqual([]);
  await expect(page.getByRole('link', { name: 'Volver al panel general' })).toHaveCount(0);
  await expect.poll(() => page.evaluate(k => localStorage.getItem(k), `galpon:${id}:pronoia_token`))
    .toBe('gerente-alcoven-sintetico');

  await context.route('**/api/cochinito/bancas', route => {
    if (route.request().method() !== 'POST') return route.fallback();
    const body = route.request().postDataJSON();
    expect(body).toMatchObject({ nombre: 'Caja de ALCOVEN', tipo: 'efectivo', moneda: 'USD' });
    expect(body).not.toHaveProperty('telegramChatId');
    expect(body).not.toHaveProperty('telegramReportesActivos');
    expect(route.request().headers().authorization).toBe('Bearer gerente-alcoven-sintetico');
    return route.fulfill({ status: 201, json: { banca: { id, saldo: 0, ...body } } });
  });
  await abrir(page, `/galpones/alcoven/${id}/wallet`);
  await page.getByRole('button', { name: 'Crear la primera cuenta', exact: true }).click();
  const dialogo = page.getByRole('dialog', { name: 'Nueva banca' });
  await expect(dialogo.getByText(/Grupo de Telegram/)).toHaveCount(0);
  await dialogo.getByRole('button', { name: /Efectivo/ }).click();
  await dialogo.getByPlaceholder('Ej: BNC USD, Binance USDT, Caja chica').fill('Caja de ALCOVEN');
  await dialogo.getByRole('button', { name: 'Crear banca' }).click();
  await expect(page.getByText('Cuenta creada.', { exact: true })).toBeVisible();
  await expect(dialogo).toHaveCount(0);
});

test('Wallet principal envía a ALCOVEN y conserva la referencia al reintentar', async ({ env: { context, page } }) => {
  const origen = '525d6ed7-8aa0-4da7-aa91-e64480c08ae4';
  const destino = 'dec59db1-c881-4402-a817-5623a3fb6fa9';
  const intentos: Array<{ intento: string; origen: string; destino: string; monto: number }> = [];
  await context.route(/\/api\/cochinito\/bancas(?:\?|$)/, route => route.fulfill({ json: { bancas: [{
    id: origen, nombre: 'Caja Pronoia', tipo: 'efectivo', saldo: 125, moneda: 'USD', descripcion: '', archivada: false,
  }] } }));
  await context.route('**/api/galpones-compartidos/envio-alcoven', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { cajas: [
      { id: destino, nombre: 'Caja ALCOVEN', moneda: 'USD' }, { id, nombre: 'Caja en bolívares', moneda: 'VES' },
    ] } });
    const envio = route.request().postDataJSON();
    intentos.push(envio);
    if (intentos.length === 1) return route.fulfill({ status: 503, json: { error: 'No se pudo confirmar el envío.' } });
    return route.fulfill({ status: 200, json: { id: envio.intento } });
  });

  await abrir(page, '/wallet');
  await page.getByRole('button', { name: 'Enviar a ALCOVEN' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Enviar fondos a ALCOVEN' });
  await dialogo.getByLabel('Cuenta de origen en Pronoia').selectOption(origen);
  await expect(dialogo.getByLabel('Cuenta de destino en ALCOVEN').locator(`option[value="${id}"]`)).toHaveCount(0);
  await dialogo.getByLabel('Cuenta de destino en ALCOVEN').selectOption(destino);
  await dialogo.getByLabel('Monto USD').fill('12,50');
  await dialogo.getByRole('button', { name: 'Registrar envío' }).click();
  await expect(dialogo.getByRole('alert')).toContainText('No se pudo confirmar');
  await dialogo.getByRole('button', { name: 'Cerrar' }).click();
  await abrir(page, '/wallet');
  await page.getByRole('button', { name: 'Enviar a ALCOVEN' }).click();
  await dialogo.getByRole('button', { name: 'Reintentar envío' }).click();
  await expect(page.getByText('Envío a ALCOVEN registrado en ambas Wallets.')).toBeVisible();
  expect(intentos).toHaveLength(2);
  expect(intentos[0]).toMatchObject({ origen, destino, monto: 12.5 });
  expect(intentos[1]).toEqual(intentos[0]);
});


test('recupera el pesaje de ALCOVEN al recargar y al volver a abrir una pestaña', async ({ env: { context, page } }) => {
  await context.route('**/api/galpones-administrados', route => route.fulfill({ status: 403 }));
  await context.route('**/api/galpones-compartidos', route => route.fulfill({
    json: { galpones: [{ id, nombre: 'ALCOVEN', habilitado: true, gerentes: [] }] },
  }));
  await context.route(`**/api/galpones-compartidos/${id}/sesion`, route => route.fulfill({ json: { token: 'delegado-sintetico' } }));
  await context.route('**/api/auth/me', route => route.fulfill({ json: { usuario: {
    ...USUARIOS.superadmin,
    rol: route.request().headers().authorization === 'Bearer delegado-sintetico' ? 'superadmin' : 'administracion',
    puedeVolverAlPanelGeneral: route.request().headers().authorization === 'Bearer delegado-sintetico',
  } } }));

  await abrir(page, '/sucursal');
  await page.getByRole('button', { name: 'Abrir panel' }).click();
  const pesaje = `/galpones/alcoven/${id}/pesaje`;
  await expect(page.getByRole('region', { name: 'Operación activa' }).getByRole('img', { name: 'ALCOVEN' })).toBeVisible();
  await abrir(page, pesaje);
  await llenarCompraConFotos(page, { bruto: '12345.678' });
  await page.getByPlaceholder('Notas del pesaje').fill('Solo en ALCOVEN');
  await expect.poll(() => page.evaluate(prefijo => Object.keys(localStorage)
    .some(k => k.startsWith(prefijo) && k.includes('pesaje-nuevo')), `galpon:${id}:`)).toBe(true);

  await page.reload();
  await expect(page.getByPlaceholder('Notas del pesaje')).toHaveValue('Solo en ALCOVEN');
  await expect(page.getByRole('button', { name: 'Proveedor Uno E2E' })).toBeVisible();
  const material = page.getByText('Material 1', { exact: true }).locator('xpath=ancestor::div[contains(@class,"border")][1]');
  await expect(material.getByPlaceholder('0.00').last()).toHaveValue('12345.678');
  await page.close();
  const reabierta = await context.newPage();
  await abrir(reabierta, pesaje);
  await expect(reabierta.getByPlaceholder('Notas del pesaje')).toHaveValue('Solo en ALCOVEN');
  await expect(reabierta.locator('img[src^="blob:"]')).toHaveCount(2);

  await abrir(reabierta, '/pesaje');
  await expect(reabierta.getByPlaceholder('Notas del pesaje')).toHaveValue('');
  await reabierta.getByPlaceholder('Notas del pesaje').fill('Solo en Pronoia');
  await reabierta.reload();
  await expect(reabierta.getByPlaceholder('Notas del pesaje')).toHaveValue('Solo en Pronoia');
  await abrir(reabierta, pesaje);
  await expect(reabierta.getByPlaceholder('Notas del pesaje')).toHaveValue('Solo en ALCOVEN');
});


test('Wallet anula un envio a ALCOVEN desde su egreso', async ({ env: { context, page } }) => {
  const envio = '00000000-0000-4000-8000-000000000041';
  const banca = '00000000-0000-4000-8000-000000000042';
  const fecha = '2026-12-02';
  let anulado = false;
  await context.route('**/api/cochinito/bancas*', route => route.fulfill({ json: { bancas: [
    { id: banca, nombre: 'Caja de origen', saldo: 100, moneda: 'USD', tipo: 'efectivo', archivada: false },
  ] } }));
  await context.route('**/api/cochinito/movimientos/' + envio, route => route.fulfill({ json: {
    bancaOrigenNombre: 'Caja de origen',
    movimiento: {
      id: envio, grupoId: envio, tipo: 'egreso', monto: 25, moneda: 'USD', bancaOrigenId: banca,
      descripcion: 'Transferencia a ALCOVEN', fecha, creadoEn: fecha + 'T12:00:00Z', comprobantes: [],
      referencia: 'ENVIO-ALCOVEN:' + envio, anulado, anuladoMotivo: anulado ? 'Envio duplicado' : null,
    },
  } }));
  await context.route('**/api/galpones-compartidos/envio-alcoven/' + envio + '/anular', route => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON()).toEqual({ motivo: 'Envio duplicado' });
    anulado = true;
    return route.fulfill({ json: { id: envio } });
  });

  await abrir(page, '/cochinito/movimientos/' + envio);
  await expect(page.getByRole('button', { name: 'Editar', exact: true })).toHaveCount(0);
  const anular = page.getByRole('button', { name: 'Anular envío', exact: true });
  await anular.click();
  const dialogo = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Anular envío' }) });
  await dialogo.getByPlaceholder('Ej: Registrado por error').fill('Envio duplicado');
  await dialogo.getByRole('button', { name: 'Anular envío' }).click();
  await expect(page.getByText('Envío anulado en Pronoia y ALCOVEN.')).toBeVisible();
  await expect(anular).toHaveCount(0);
});


test('la cuenta elegida se lee completa en una pantalla angosta', async ({ env: { context, page } }) => {
  const origen = '00000000-0000-4000-8000-000000000061';
  const destino = '00000000-0000-4000-8000-000000000062';
  const nombre = 'Cuenta principal en efectivo de ALCOVEN con saldo reservado para las recepciones';
  await page.setViewportSize({ width: 320, height: 740 });
  await context.route(/\/api\/cochinito\/bancas(?:\?|$)/, route => route.fulfill({ json: { bancas: [
    { id: origen, nombre: 'Caja Pronoia', tipo: 'efectivo', saldo: 125, moneda: 'USD', archivada: false },
  ] } }));
  await context.route('**/api/galpones-compartidos/envio-alcoven', route => route.fulfill({
    json: { cajas: [{ id: destino, nombre, moneda: 'USD' }] },
  }));
  await abrir(page, '/wallet');
  await page.getByRole('button', { name: 'Enviar a ALCOVEN' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Enviar fondos a ALCOVEN' });
  await dialogo.getByLabel('Cuenta de origen en Pronoia').selectOption(origen);
  const seleccion = dialogo.getByLabel('Cuenta de destino en ALCOVEN');
  await seleccion.selectOption(destino);
  await expect(seleccion.locator('..').locator('span')).toBeVisible();
  await expect(seleccion.locator('..').locator('span')).toContainText(nombre);
});
