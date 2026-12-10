import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { chromium, devices, type BrowserContext } from '@playwright/test';
import { expect, test } from '../fixtures/test';
import { ID, jwtFalso, TICKETS_INICIALES } from '../fixtures/datos';
import { abrir, archivoFoto, botonGenerarTicket, contarRegistrosIDB, encolarCompraSinRed, esperarShellOffline, leerColaIndexedDB, llenarCompraConFotos, modoAvion } from '../support/app';
import { ApiSimulada } from '../support/api-simulada';

const galpon = 'b2341432-dfaa-4ace-8947-dff9a7f5b815';
const rutaAlcoven = '/galpones/alcoven/' + galpon + '/pesaje';
const rutaFotosAlcoven = '/api/galpones-compartidos/' + galpon + '/comprobantes';
const tokenPrincipal = jwtFalso('superadmin');
const tokenAlcoven = jwtFalso('superadmin', 8 * 3600);

test('con señal aparente confirma el guardado aunque la subida esté detenida y recupera el envío tras recargar', async ({ env }) => {
  const { page, context, api } = env;
  const urlFotos = '**/api/uploads/tickets';
  await abrir(page, '/pesaje');
  await llenarCompraConFotos(page);
  await page.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
  await expect(page.getByText('Borrador guardado en este dispositivo.')).toBeVisible();
  let liberarSubida!: () => void;
  const subidaDetenida = new Promise<void>(resolve => { liberarSubida = resolve; });
  let inicioSubida = false;
  await context.route(urlFotos, async route => {
    inicioSubida = true;
    await subidaDetenida;
    await route.abort('failed').catch(() => undefined);
  });
  try {
    await botonGenerarTicket(page).click();
    await expect(page.getByText(/PEND-\d+: Guardado en el teléfono/)).toBeVisible();
    await expect(page.getByText('Proveedor *').locator('xpath=..').getByText('— Selecciona —')).toBeVisible();
    await expect.poll(() => inicioSubida).toBe(true);
    const [pendiente] = await leerColaIndexedDB(page);
    expect(pendiente.fotos).toHaveLength(2);
    expect(api.postsTicket).toHaveLength(0);
    liberarSubida();
    await context.unroute(urlFotos);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect.poll(() => api.ticketsCreados.length, { timeout: 30_000 }).toBe(1);
    await expect.poll(async () => (await leerColaIndexedDB(page)).length).toBe(0);
    expect(api.postsTicket[0].clientRequestId).toBe(pendiente.id);
    expect(api.subidas).toBe(2);
  } finally {
    liberarSubida();
  }
});

test('recupera las selecciones del borrador después de recibir catálogos incompletos', async ({ env }) => {
  const { page, context } = env;
  await abrir(page, '/pesaje');
  await llenarCompraConFotos(page, { pesoGlobal: '125' });
  await page.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
  await expect(page.getByText('Borrador guardado en este dispositivo.')).toBeVisible();
  await context.route('**/api/proveedores', route => route.fulfill({ json: { proveedores: [] } }));
  await context.route('**/api/lotes', route => route.fulfill({ json: { lotes: [] } }));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/Algunas selecciones no aparecen/)).toBeVisible();
  await expect(page.getByPlaceholder('0.000').first()).toHaveValue('125');
  await expect(page.locator('img[src^="blob:"]')).toHaveCount(2);
  await context.unroute('**/api/proveedores');
  await context.unroute('**/api/lotes');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: /Proveedor Uno E2E/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Lote 1 E2E/ })).toBeVisible();
});

test('cerrar un ticket en proceso conserva su borrador de finalización', async ({ env }) => {
  const { page, context } = env;
  await context.route(/\/api\/tickets-pesaje(?:\?|$)/, route => {
    if (route.request().method() !== 'GET') return route.fallback();
    return route.fulfill({ json: { tickets: [{ ...TICKETS_INICIALES[0], estado: 'bruto' }] } });
  });
  await abrir(page, '/pesaje');
  await page.getByText('Proveedor *').locator('xpath=..').getByRole('button').click();
  await page.getByRole('button', { name: /Proveedor Uno E2E/ }).click();
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  const notas = page.getByLabel('Notas del pesaje (opcional)');
  await notas.fill('Detalle pendiente de completar');
  await page.getByRole('button', { name: 'Cerrar y conservar borrador' }).click();
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(notas).toHaveValue('Detalle pendiente de completar');
});

test('una venta y un pesaje global quedan en cola aunque el servidor siga esperando', async ({ env }) => {
  const { page, context } = env;
  await context.route('**/api/uploads/tickets', route => route.abort('failed'));
  await abrir(page, '/pesaje');
  await llenarCompraConFotos(page, { tipo: 'venta' });
  await botonGenerarTicket(page).click();
  await expect(page.getByText(/PEND-1: Guardado en el teléfono/)).toBeVisible();
  await page.getByRole('button', { name: /^Compra/ }).click();
  await llenarCompraConFotos(page, { soloGlobal: true, pesoGlobal: '45' });
  await page.getByRole('button', { name: 'Guardar pesaje global, completar después' }).click();
  await expect(page.getByText(/PEND-2: Guardado en el teléfono/)).toBeVisible();
  const cola = await leerColaIndexedDB(page);
  expect(cola).toEqual(expect.arrayContaining([
    expect.objectContaining({ payload: expect.objectContaining({ tipo: 'venta', estado: 'completo' }), fotos: expect.any(Array) }),
    expect.objectContaining({ payload: expect.objectContaining({ tipo: 'compra', estado: 'bruto', pesoGlobal: 45 }), fotos: [expect.any(Object)] }),
  ]));
});

test('el traslado y la recepción guardan sus fotos en cola mientras la subida falla', async ({ env }) => {
  const { page, context } = env;
  const id = 'be93baa1-a105-4943-bff2-d947fd4506fa';
  await context.route('**/api/uploads/tickets', route => route.abort('failed'));
  await context.route('**/api/traslados', route => route.fulfill({ json: { traslados: [{
    id, codigo: 'Traslado-0042', numero: 42, estado: 'pendiente', createdAt: new Date().toISOString(),
    almacenOrigenId: ID.almacen1, almacenDestinoId: ID.almacen2, pesoNetoEnviado: 35, fotos: [],
    materiales: [{ id: ID.producto1, productoId: ID.producto1, nombreProducto: 'Chatarra E2E', pesoBruto: 35, tara: 0, pesoNeto: 35, fotos: [] }],
  }] } }));
  await abrir(page, '/pesaje');
  await page.getByRole('button', { name: /^Traslado/ }).click();
  await page.getByText('Almacén origen *').locator('xpath=..').getByRole('button').click();
  await page.getByRole('button', { name: /Almacen Principal E2E/ }).click();
  await page.getByText('Almacén destino *').locator('xpath=..').getByRole('button').click();
  await page.getByRole('button', { name: /Almacen Secundario E2E/ }).click();
  const material = page.getByText('Material 1', { exact: true }).locator('xpath=ancestor::div[contains(@class,"border")][1]');
  await material.getByText('Material *').locator('xpath=..').getByRole('button').click();
  await page.getByRole('button', { name: /Chatarra E2E/ }).click();
  await material.getByPlaceholder('0.00').last().fill('35');
  await material.locator('input[type=file]:not([capture])').setInputFiles(archivoFoto('traslado.png'));
  await page.getByRole('button', { name: 'Generar traslado' }).click();
  await expect(page.getByText(/PEND-1: Guardado en el teléfono/)).toBeVisible();
  await page.getByRole('tab', { name: 'Tickets', exact: true }).click();
  await page.getByRole('button', { name: 'Recepcionar', exact: true }).click();
  const recepcion = page.getByRole('dialog');
  await recepcion.locator('input[type=file]:not([capture])').setInputFiles(archivoFoto('recepcion.png'));
  await recepcion.getByRole('button', { name: 'Confirmar recepción' }).click();
  await expect(page.getByText(/Recepción de Traslado-0042: Guardado en el teléfono/)).toBeVisible();
  const cola = await leerColaIndexedDB(page);
  expect(cola).toHaveLength(2);
  expect(cola.map(op => [op.tipo, op.endpoint])).toEqual(expect.arrayContaining([
    ['traslado', '/api/traslados'], ['traslado_completar', `/api/traslados/${id}/completar`],
  ]));
  expect(cola.every(op => Array.isArray(op.fotos) && op.fotos.length === 1)).toBe(true);
});

test('conserva ambos pesajes con fotos al cerrar el navegador y sincroniza cada uno en su operacion', async ({ baseURL }) => {
  test.setTimeout(100_000);
  if (!baseURL) throw Error('Falta la URL del servidor de prueba');
  const api = new ApiSimulada(baseURL);
  const temporal = resolve(tmpdir());
  const perfil = await mkdtemp(join(temporal, 'pronoia-e2e-'));
  const fotosAlcoven: string[] = [];

  const sesiones = async (contexto: BrowserContext) => {
    await api.instalar(contexto);
    await contexto.route('**' + rutaFotosAlcoven, async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      expect(route.request().headers().authorization).toBe('Bearer ' + tokenAlcoven);
      expect(route.request().headers()['content-type']).toContain('multipart/form-data');
      expect(route.request().postDataBuffer()?.length ?? 0).toBeGreaterThan(100);
      const ruta = rutaFotosAlcoven + '/foto-' + (fotosAlcoven.length + 1) + '.jpg';
      fotosAlcoven.push(ruta);
      await route.fulfill({ json: { ruta } });
    });
  };

  const opciones = { ...devices['Pixel 7'], baseURL, locale: 'es-VE', timezoneId: 'America/Caracas' };
  try {
    const antes = await chromium.launchPersistentContext(perfil, opciones);
    const principal = antes.pages()[0] ?? await antes.newPage();
    let idPrincipal: string;
    let idAlcoven: string;
    try {
      await sesiones(antes);
      await antes.addInitScript(({ galpon, tokenPrincipal, tokenAlcoven }) => {
        localStorage.setItem('pronoia_token', tokenPrincipal);
        localStorage.setItem('galpon:' + galpon + ':pronoia_token', tokenAlcoven);
      }, { galpon, tokenPrincipal, tokenAlcoven });

      await abrir(principal, '/pesaje');
      await expect(principal.getByRole('heading', { name: /Pesaje global/ })).toBeVisible();
      await expect.poll(() => principal.evaluate(async () => {
        try {
          // Este ensayo prueba el guardado y la sincronizacion. Las demas pruebas
          // de la suite cubren el registro automatico del service worker.
          const registro = await navigator.serviceWorker.register('/sw.js');
          return registro.active?.state;
        } catch (error) {
          return String(error);
        }
      }), { timeout: 20_000 }).toBe('activated');
      await esperarShellOffline(principal);
      await expect.poll(() => contarRegistrosIDB(principal, 'catalogos')).toBeGreaterThan(0);
      const alcoven = await antes.newPage();
      await abrir(alcoven, rutaAlcoven);
      await expect.poll(() => contarRegistrosIDB(alcoven, 'catalogos', galpon)).toBeGreaterThan(0);
      await modoAvion({ api, context: antes, page: principal }, true);
      await encolarCompraSinRed({ api, context: antes, page: principal }, { bruto: '86' });
      await encolarCompraSinRed({ api, context: antes, page: alcoven }, { bruto: '91' });
      await expect(principal.getByText(/PEND-\d+/).first()).toBeVisible();
      await expect(alcoven.getByText(/PEND-\d+/).first()).toBeVisible();
      const colaPrincipal = await leerColaIndexedDB(principal);
      const colaAlcoven = await leerColaIndexedDB(alcoven, galpon);
      expect(colaPrincipal).toHaveLength(1);
      expect(colaAlcoven).toHaveLength(1);
      expect(colaPrincipal[0].fotos).toHaveLength(2);
      expect(colaAlcoven[0].fotos).toHaveLength(2);
      idPrincipal = String(colaPrincipal[0].id);
      idAlcoven = String(colaAlcoven[0].id);
      expect(idPrincipal).not.toBe(idAlcoven);
      expect(api.postsTicket).toHaveLength(0);
    } finally { await antes.close(); }

    const despues = await chromium.launchPersistentContext(perfil, opciones);
    try {
      await sesiones(despues);
      api.setOnline(true);
      const page = despues.pages()[0] ?? await despues.newPage();
      await abrir(page, '/pesaje');
      await expect.poll(() => api.ticketsCreados.length, { timeout: 25_000 }).toBe(1);
      await expect.poll(async () => (await leerColaIndexedDB(page)).length).toBe(0);
      expect((await leerColaIndexedDB(page, galpon))[0]?.id).toBe(idAlcoven);
      expect(fotosAlcoven).toHaveLength(0);

      await abrir(page, rutaAlcoven);
      await expect.poll(() => api.ticketsCreados.length, { timeout: 25_000 }).toBe(2);
      await expect.poll(async () => (await leerColaIndexedDB(page, galpon)).length).toBe(0);
      const envios = api.peticiones.filter(p => p.metodo === 'POST' && p.ruta === '/api/tickets-pesaje');
      expect(envios.map(p => [p.auth, (p.cuerpo as { clientRequestId: string }).clientRequestId])).toEqual([
        ['Bearer ' + tokenPrincipal, idPrincipal], ['Bearer ' + tokenAlcoven, idAlcoven],
      ]);
      expect(api.subidas).toBe(2);
      expect(fotosAlcoven).toHaveLength(2);
      const ticketAlcoven = JSON.stringify(api.postsTicket[1]);
      for (const foto of fotosAlcoven) expect(ticketAlcoven).toContain(foto);
      expect(api.bloqueadas).toEqual([]);
    } finally { await despues.close(); }
  } finally {
    if (dirname(resolve(perfil)) === temporal && basename(perfil).startsWith('pronoia-e2e-')) {
      await rm(perfil, { recursive: true, force: true, maxRetries: 3 });
    }
  }
});
