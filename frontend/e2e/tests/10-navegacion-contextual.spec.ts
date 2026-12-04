import { expect, test } from '../fixtures/test';
import { USUARIOS } from '../fixtures/datos';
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

for (const { entidad, ruta, accion, verbo, endpoint } of [
  { entidad: 'proveedor', ruta: 'proveedores', accion: 'Registrar pago', verbo: 'pagar', endpoint: 'pagos' },
  { entidad: 'cliente', ruta: 'clientes', accion: 'Registrar cobro', verbo: 'cobrar', endpoint: 'cobros' },
]) {
  test(`${entidad} registra dinero en Wallet desde su estado de cuenta sin seleccionar facturas`, async ({ env: { context, page } }) => {
    const id = '4296bbb9-1c35-402d-9ced-957d8110905e';
    const bancaId = '1a08b173-d972-4339-9f38-63a6d1595c4f';
    const estado = `/${ruta}/${id}/estado-cuenta`;
    await context.route(`**/api${estado}**`, route => route.fulfill({ json: {
      entidad: { id, tipo: entidad, nombre: 'Contraparte de prueba' },
      entradas: [{ fecha, tipo: 'factura', descripcion: 'Factura emitida', referencia: 'F-001', cargo: 200, abono: 0 }],
      totales: { facturado: 200, pagado: 0, saldo: 200 }, saldoActual: 200,
    } }));
    await context.route('**/api/cochinito/bancas', route => route.fulfill({ json: { bancas: [
      { id: bancaId, nombre: 'Caja USD de prueba', moneda: 'USD', saldoActual: 100, activo: true },
    ] } }));
    await context.route('**/api/**/categorias', route => route.fulfill({ json: { categorias: [] } }));
    await context.route(`**/api/${endpoint}/multiple`, route => route.fulfill({
      status: 201,
      json: { grupoId: id, movimientoPrincipalId: id, movimientoIds: [id], numeroAdelanto: 1, numeroAnticipo: 1 },
    }));
    await abrir(page, estado);
    await page.getByRole('button', { name: accion }).click();
    const dialogo = page.getByRole('dialog', { name: accion });
    await dialogo.getByRole('button', { name: entidad === 'proveedor' ? 'Adelanto' : 'Anticipo', exact: true }).click();
    await expect(dialogo.getByText(/facturas pendientes|cruzar/i)).toHaveCount(0);
    await dialogo.getByLabel(`Monto a ${verbo} (USD)`).fill('25');
    await dialogo.getByRole('button', { name: 'Cuenta o caja' }).click();
    await page.getByText('Caja USD de prueba', { exact: true }).click();
    const envio = page.waitForRequest(req => req.url().endsWith(`/api/${endpoint}/multiple`) && req.method() === 'POST');
    await dialogo.getByRole('button', { name: accion }).click();
    expect((await envio).postDataJSON()).toMatchObject({ montoUsd: 25, items: [], bancas: [{ bancaId, monto: 25, moneda: 'USD' }] });
    await expect(dialogo).toHaveCount(0);
  });
}

for (const [operacion, tipo] of [
  ['Pronoia', 'proveedor'], ['ALCOVEN', 'proveedor'], ['Pronoia', 'cliente'], ['ALCOVEN', 'cliente'],
] as const) {
test(`${operacion}: el ${tipo} liquida el saldo neto y puede elegir varias facturas en un parcial`, async ({ env: { context, page } }) => {
  const id = '4296bbb9-1c35-402d-9ced-957d8110905e';
  const bancaId = '1a08b173-d972-4339-9f38-63a6d1595c4f';
  const esCliente = tipo === 'cliente';
  const estado = `/${esCliente ? 'clientes' : 'proveedores'}/${id}/estado-cuenta`;
  const endpoint = `/api/${esCliente ? 'cobros' : 'pagos'}/multiple`;
  const accion = esCliente ? 'Registrar cobro' : 'Registrar pago';
  const monto = esCliente ? 'Monto a cobrar (USD)' : 'Monto a pagar (USD)';
  const parcial = esCliente ? 'Cobro parcial' : 'Pago parcial';
  const factura1 = '220f576c-5838-40c4-b95c-d611dece8b41';
  const factura2 = '6a3b8a50-71b1-4a45-87b7-34d863f8fb19';
  const debito = 'dcb23d34-b4a3-4fae-b60b-f18cd221ccb8';
  const credito = '7a23146c-4fb3-43ac-9648-f52c2565da41';
  const adelanto = '6121a763-28d6-4ea6-b9b7-788b97dac673';
  const galponId = 'b2341432-dfaa-4ace-8947-dff9a7f5b815';
  const prefijo = operacion === 'ALCOVEN' ? `/galpones/alcoven/${galponId}` : '';
  if (prefijo) {
    await context.route('**/api/galpones-compartidos', route => route.fulfill({ json: {
      galpones: [{ id: galponId, nombre: 'ALCOVEN', habilitado: true, gerentes: [] }],
    } }));
    await context.route(`**/api/galpones-compartidos/${galponId}/sesion`, route =>
      route.fulfill({ json: { token: 'alcoven-pagos-sintetico' } }));
    await context.route('**/api/auth/me', route => route.fulfill({ json: { usuario: {
      ...USUARIOS.superadmin,
      puedeVolverAlPanelGeneral: route.request().headers().authorization === 'Bearer alcoven-pagos-sintetico',
    } } }));
    await abrir(page, '/sucursal');
    await page.getByRole('button', { name: 'Abrir panel' }).click();
    await expect(page).toHaveURL(new RegExp(prefijo));
    await expect(page.locator('html')).toHaveAttribute('data-operacion', 'alcoven');
  }
  const fila = { fecha, cargo: 0, abono: 0, descripcion: '' };
  await context.route(`**/api${estado}**`, route => {
    const filtrado = new URL(route.request().url()).searchParams.has('desde');
    return route.fulfill({ json: {
      entidad: { id, tipo, nombre: 'Contraparte de prueba' },
      entradas: filtrado ? [] : [
        { ...fila, tipo: 'factura', facturaId: factura1, referencia: 'C-0001', cargo: 130, facturaPendiente: 100 },
        { ...fila, tipo: 'factura', facturaId: factura2, referencia: 'C-0002', cargo: 100, facturaPendiente: 100 },
        { ...fila, tipo: 'nota_debito', notaId: debito, referencia: 'ND-0001', cargo: 20, notaDisponible: 20 },
        { ...fila, tipo: 'nota_credito', notaId: credito, referencia: 'NC-0001', abono: 10, notaDisponible: 10 },
        { ...fila, tipo: 'pago', referencia: 'PG-0001', abono: 30 },
        { ...fila, tipo: 'adelanto', pagoId: adelanto, referencia: 'AD-0001', abono: 25, adelantoDisponible: 25 },
      ],
      totales: filtrado ? { facturado: 0, pagado: 0, saldo: 0 } : { facturado: 250, pagado: 65, saldo: 185 },
      saldoActual: 185,
    } });
  });
  await context.route('**/api/cochinito/bancas', route => route.fulfill({ json: { bancas: [
    { id: bancaId, nombre: 'Caja USD de prueba', moneda: 'USD', saldoActual: 500, activo: true },
  ] } }));
  await context.route('**/api/**/categorias', route => route.fulfill({ json: { categorias: [] } }));
  await context.route(`**${endpoint}`, route => route.fulfill({
    status: 201, json: { grupoId: id, movimientoPrincipalId: id, movimientoIds: [id], numeroPago: 1, numeroCobro: 1 },
  }));
  await abrir(page, `${prefijo}${estado}?desde=${fecha}`);
  const abrirPago = async () => {
    await page.getByRole('button', { name: accion, exact: true }).click();
    return page.getByRole('dialog', { name: accion });
  };
  const registrar = async (dialogo: Awaited<ReturnType<typeof abrirPago>>) => {
    await dialogo.getByRole('button', { name: 'Cuenta o caja' }).click();
    await page.getByText('Caja USD de prueba', { exact: true }).click();
    const envio = page.waitForRequest(req => req.url().endsWith(endpoint) && req.method() === 'POST');
    await dialogo.getByRole('button', { name: accion, exact: true }).click();
    const peticion = await envio;
    if (prefijo) expect(peticion.headers().authorization).toBe('Bearer alcoven-pagos-sintetico');
    const payload = peticion.postDataJSON();
    await expect(dialogo).toHaveCount(0);
    return payload;
  };

  let dialogo = await abrirPago();
  await expect(dialogo.getByText(/Saldo actual de la cuenta/)).toContainText(/185[.,]00 USD/);
  await dialogo.getByRole('button', { name: esCliente ? 'Cobrar todo' : 'Pagar todo' }).click();
  await expect(dialogo.getByLabel(monto)).toHaveValue('185.00');
  expect(await registrar(dialogo)).toMatchObject({ [esCliente ? 'clienteId' : 'proveedorId']: id, montoUsd: 185, items: [
    { tipo: 'factura', id: factura1, montoUsd: 100 }, { tipo: 'factura', id: factura2, montoUsd: 100 },
    { tipo: 'nota_debito', id: debito, montoUsd: 20 }, { tipo: 'nota_credito', id: credito, montoUsd: 10 },
    { tipo: 'adelanto', id: adelanto, montoUsd: 25 },
  ] });

  dialogo = await abrirPago();
  await dialogo.getByRole('button', { name: parcial }).click();
  await dialogo.getByRole('checkbox', { name: /C-0002/ }).check();
  await expect(dialogo.getByLabel(monto)).toHaveValue('100.00');
  await dialogo.getByLabel(monto).fill('101');
  await expect(dialogo.getByRole('alert')).toContainText('El monto supera');
  await expect(dialogo.getByRole('button', { name: accion, exact: true })).toBeDisabled();
  await dialogo.getByLabel('Monto de la cuenta (USD)').fill('75');
  await expect(dialogo.getByLabel(monto)).toHaveValue('75');
  expect(await registrar(dialogo)).toMatchObject({ soloFacturas: true, montoUsd: 75, items: [
    { tipo: 'factura', id: factura1, montoUsd: 25 }, { tipo: 'factura', id: factura2, montoUsd: 75 },
    { tipo: 'adelanto', id: adelanto, montoUsd: 25 },
  ] });

  dialogo = await abrirPago();
  await dialogo.getByRole('button', { name: parcial }).click();
  await dialogo.getByRole('checkbox', { name: /C-0001/ }).check();
  await dialogo.getByRole('checkbox', { name: /C-0002/ }).check();
  await expect(dialogo.getByLabel(monto)).toHaveValue('175.00');
  await dialogo.getByLabel(monto).fill('176');
  await expect(dialogo.getByRole('button', { name: accion, exact: true })).toBeDisabled();
  await dialogo.getByLabel(monto).fill('150');
  expect(await registrar(dialogo)).toMatchObject({ soloFacturas: true, montoUsd: 150, items: [
    { tipo: 'factura', id: factura1, montoUsd: 100 }, { tipo: 'factura', id: factura2, montoUsd: 75 },
    { tipo: 'adelanto', id: adelanto, montoUsd: 25 },
  ] });
});
}

test('aplica un adelanto existente sin generar un segundo egreso', async ({ env: { context, page } }) => {
  const id = '4296bbb9-1c35-402d-9ced-957d8110905e';
  const facturaId = '220f576c-5838-40c4-b95c-d611dece8b41';
  const adelantoId = '6121a763-28d6-4ea6-b9b7-788b97dac673';
  const estado = `/proveedores/${id}/estado-cuenta`;
  await context.route(`**/api${estado}**`, route => route.fulfill({ json: {
    entidad: { id, tipo: 'proveedor', nombre: 'Proveedor de prueba' },
    entradas: [
      { fecha, tipo: 'factura', facturaId, referencia: 'C-0096', descripcion: 'Compra', cargo: 38.46, abono: 0, facturaPendiente: 38.46 },
      { fecha, tipo: 'adelanto', pagoId: adelantoId, referencia: 'AD-0051', descripcion: 'Adelanto', cargo: 0, abono: 37.58, adelantoDisponible: 37.58 },
    ],
    totales: { facturado: 38.46, pagado: 37.58, saldo: 0.88 },
    saldoActual: 0.88,
  } }));
  await context.route('**/api/pagos/multiple', route => route.fulfill({ status: 201, json: {
    grupoId: id, movimientoPrincipalId: null, movimientoIds: [], numeroCruce: 1,
  } }));
  await abrir(page, estado);
  await page.getByRole('button', { name: 'Registrar pago' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Registrar pago' });
  await dialogo.getByRole('button', { name: 'Pago parcial' }).click();
  await expect(dialogo.getByRole('checkbox', { name: /C-0096.*0[.,]88 USD/ })).toBeVisible();
  await expect(dialogo.getByText(/37[.,]58 USD de adelanto/)).toBeVisible();
  const peticion = page.waitForRequest(req => req.url().endsWith('/api/pagos/multiple') && req.method() === 'POST');
  await dialogo.getByRole('button', { name: 'Aplicar adelanto', exact: true }).click();
  expect((await peticion).postDataJSON()).toMatchObject({ montoUsd: 0, bancas: [], soloFacturas: true, items: [
    { tipo: 'factura', id: facturaId, montoUsd: 37.58 },
    { tipo: 'adelanto', id: adelantoId, montoUsd: 37.58 },
  ] });
  await expect(page.getByText(/Crédito aplicado/)).toBeVisible();
});

test('desde Ventas abre el cobro con la factura elegida y su saldo pendiente', async ({ env: { context, page } }) => {
  const clienteId = '4296bbb9-1c35-402d-9ced-957d8110905e';
  const factura = {
    id: '6a3b8a50-71b1-4a45-87b7-34d863f8fb19', codigo: 'V-0002', nombreEntidad: 'Cliente de prueba',
    entidadId: clienteId, tipo: 'venta', estado: 'pendiente', total: 150, montoPagado: 40, items: [], ticketIds: [],
    createdAt: `${fecha}T13:00:00Z`,
  };
  await context.route(`**/api/facturas-venta/${factura.id}`, route => route.fulfill({ json: { factura } }));
  await context.route(`**/api/clientes/${clienteId}/estado-cuenta**`, route => route.fulfill({ json: {
    entidad: { id: clienteId, tipo: 'cliente', nombre: factura.nombreEntidad },
    entradas: [{ fecha, tipo: 'factura', facturaId: factura.id, facturaPendiente: 110, cargo: 150, abono: 0, referencia: factura.codigo, descripcion: 'Venta' }],
    totales: { facturado: 150, pagado: 65, saldo: 85 }, saldoActual: 85,
  } }));
  await abrir(page, `/ventas/${factura.id}`);
  await expect(page.getByText('Cobrado', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Saldo pendiente', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'IR A COBRAR' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Registrar cobro' });
  await expect(dialogo.getByRole('checkbox', { name: /V-0002/ })).toBeChecked();
  await expect(dialogo.getByLabel('Monto a cobrar (USD)')).toHaveValue('110.00');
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
