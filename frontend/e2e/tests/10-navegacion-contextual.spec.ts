import { expect, test } from '../fixtures/test';
import { abrir } from '../support/app';

const proveedor = 'prueba-proveedor';
const rutaProveedor = `/proveedores/${proveedor}`;
const fecha = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Caracas' }).format(new Date());

test('las flechas del estado de cuenta recorren factura, pago y nota del mismo proveedor', async ({ env: { context, page } }) => {
  const nombre = 'Proveedor con historial';
  const factura = { id: 'compra-1', codigo: 'C-0001', entidadId: proveedor, nombreEntidad: nombre,
    items: [], ticketIds: [], total: 50, montoPagado: 0, estado: 'emitida', createdAt: `${fecha}T10:00:00Z` };
  const fila = { fecha, cargo: 0, abono: 0 };
  await context.route(`**/api${rutaProveedor}/estado-cuenta**`, route => route.fulfill({
    json: {
      entidad: { id: proveedor, tipo: 'proveedor', nombre },
      entradas: [
        { ...fila, facturaId: factura.id, tipo: 'factura', descripcion: 'Compra inicial', referencia: factura.codigo, cargo: 50 },
        { ...fila, pagoId: 'pago-1', tipo: 'pago', descripcion: 'Pago inicial', referencia: 'PG-0001', abono: 20 },
        { ...fila, notaId: 'nota-1', tipo: 'nota_credito', descripcion: 'Ajuste', referencia: 'NC-0001', abono: 5 },
      ],
      totales: { facturado: 50, pagado: 25, saldo: 25 }, saldoActual: 25,
    },
  }));
  await context.route('**/api/facturas-compra/compra-1', route => route.fulfill({ json: { factura } }));
  await context.route(`**/api${rutaProveedor}/pagos/pago-1`, route => route.fulfill({ json: { pago: {
    grupoId: 'pago-1', entidadTipo: 'proveedor', entidadId: proveedor, nombreEntidad: nombre, fecha,
    comprobantes: [], bancas: [], items: [], totalUsd: 20, codigoPago: 'PG-0001', anulado: false,
  } } }));
  await context.route(`**/api${rutaProveedor}/notas-ajuste/nota-1`, route => route.fulfill({ json: { nota: {
    id: 'nota-1', codigo: 'NC-0001', tipo: 'credito', monto: 5, motivo: 'Ajuste', fecha, nombreProveedor: nombre,
  } } }));
  await abrir(page, `${rutaProveedor}/estado-cuenta`);
  await page.getByRole('link', { name: 'C-0001', exact: true }).click({ timeout: 10_000 });
  await page.getByRole('link', { name: 'Siguiente', exact: true }).click({ timeout: 10_000 });
  await expect(page).toHaveURL(new RegExp(`${rutaProveedor}/pagos/pago-1$`));
  await page.getByRole('link', { name: 'Siguiente', exact: true }).click({ timeout: 10_000 });
  await expect(page).toHaveURL(new RegExp(`${rutaProveedor}/notas/nota-1$`));
  await page.getByRole('link', { name: 'Anterior', exact: true }).click({ timeout: 10_000 });
  await page.getByRole('link', { name: 'Anterior', exact: true }).click({ timeout: 10_000 });
  await expect(page).toHaveURL(/\/compras\/compra-1$/);
});

test('las flechas de Compras siguen la lista de facturas de proveedores distintos', async ({ env: { context, page } }) => {
  const facturas = [
    { id: 'compra-reciente', codigo: 'C-0003', nombreEntidad: 'Proveedor A', createdAt: `${fecha}T13:30:00Z` },
    { id: 'compra-anterior', codigo: 'C-0002', nombreEntidad: 'Proveedor B', createdAt: `${fecha}T13:20:00Z` },
  ].map(f => ({ ...f, items: [], ticketIds: [], total: 50, montoPagado: 0, estado: 'emitida' }));
  await context.route(/\/api\/facturas-compra(?:\?|$)/, route => route.fulfill({ json: { facturas } }));
  for (const factura of facturas) {
    await context.route(`**/api/facturas-compra/${factura.id}`, route => route.fulfill({ json: { factura } }));
  }
  await abrir(page, '/compras');
  await page.getByRole('link', { name: 'C-0003', exact: true }).click({ timeout: 10_000 });
  await page.getByRole('link', { name: 'Siguiente', exact: true }).click({ timeout: 10_000 });
  await expect(page).toHaveURL(/\/compras\/compra-anterior$/);
  await page.getByRole('link', { name: 'Anterior', exact: true }).click({ timeout: 10_000 });
  await expect(page).toHaveURL(/\/compras\/compra-reciente$/);
});


test('desde Caja Bolivares las flechas omiten los movimientos de otra banca', async ({ env: { context, page } }) => {
  const bolivares = { id: '00000000-0000-4000-8000-000000000001', nombre: 'Caja Bolivares', moneda: 'VES' };
  const dolares = { id: '00000000-0000-4000-8000-000000000002', nombre: 'Caja Dolares', moneda: 'USD' };
  const bancas = [bolivares, dolares].map(b => ({ ...b, saldo: 100, tipo: 'efectivo', archivada: false }));
  const movimientos = [
    { id: '00000000-0000-4000-8000-000000000011', descripcion: 'Movimiento reciente VES', banca: bolivares, hora: '13:40' },
    { id: '00000000-0000-4000-8000-000000000012', descripcion: 'Movimiento de otra banca', banca: dolares, hora: '13:30' },
    { id: '00000000-0000-4000-8000-000000000013', descripcion: 'Movimiento previo VES', banca: bolivares, hora: '13:20' },
  ].map(m => ({ id: m.id, descripcion: m.descripcion, tipo: 'egreso', monto: 5, moneda: m.banca.moneda,
    bancaOrigenId: m.banca.id, fecha, creadoEn: `${fecha}T${m.hora}:00Z`, comprobantes: [], anulado: false }));
  await context.route('**/api/cochinito/bancas*', route => route.fulfill({ json: { bancas } }));
  await context.route(/\/api\/cochinito\/movimientos(?:\?|$)/, route => route.fulfill({ json: { movimientos } }));
  for (const movimiento of movimientos) {
    await context.route(`**/api/cochinito/movimientos/${movimiento.id}`, route => route.fulfill({
      json: { movimiento, bancaOrigenNombre: bancas.find(b => b.id === movimiento.bancaOrigenId)?.nombre },
    }));
  }
  await abrir(page, `/wallet/registros?banca=${bolivares.id}`);
  await page.getByRole('link').filter({ hasText: 'Movimiento reciente VES' }).click({ timeout: 10_000 });
  await expect(page.getByRole('navigation', { name: 'Navegar entre movimientos' })).toContainText(/de 2/);
  const vecino = page.getByRole('link', { name: /^(Anterior|Siguiente)$/ });
  await expect(vecino).toHaveAttribute('href', new RegExp(movimientos[2].id + '$'));
  await vecino.click();
  await expect(page).toHaveURL(new RegExp(movimientos[2].id + '$'));
});
