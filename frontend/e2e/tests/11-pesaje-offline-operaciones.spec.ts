import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { chromium, devices, type BrowserContext } from '@playwright/test';
import { expect, test } from '../fixtures/test';
import { jwtFalso } from '../fixtures/datos';
import { abrir, contarRegistrosIDB, encolarCompraSinRed, esperarShellOffline, leerColaIndexedDB, modoAvion } from '../support/app';
import { ApiSimulada } from '../support/api-simulada';

const galpon = 'b2341432-dfaa-4ace-8947-dff9a7f5b815';
const rutaAlcoven = '/galpones/alcoven/' + galpon + '/pesaje';
const rutaFotosAlcoven = '/api/galpones-compartidos/' + galpon + '/comprobantes';
const tokenPrincipal = jwtFalso('superadmin');
const tokenAlcoven = jwtFalso('superadmin', 8 * 3600);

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
