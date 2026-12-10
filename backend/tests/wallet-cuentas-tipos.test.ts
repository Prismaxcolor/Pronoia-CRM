import { describe, it, expect } from 'vitest';
import type { Banca } from '../../shared/types/index.js';
import { TIPOS_WALLET as TIPOS_SHARED } from '../../shared/types/banca-wallet.js';
import { TIPOS_WALLET as TIPOS_BACKEND, crearBancaWalletSchema, actualizarBancaWalletSchema } from '../src/schemas/banca-wallet.js';
import {
  DEF_TIPOS_WALLET, avisoDeUmbral, cuentasSoportanOrdenGlobal, cuentasSoportanTipos, defTipoWallet, esCuentaPrestamo, esTipoWallet,
  etiquetaTipoWallet, grupoDeTipoWallet, grupoWalletParaGuardar, parsearNumero, tipoDeGrupo, validarUmbrales,
} from '../../frontend/src/features/wallet/wallet-tipos-cuenta';
import { GRUPOS, GRUPOS_CUENTAS, agruparCuentas, grupoCuentasDeBanca, grupoDeBanca } from '../../frontend/src/features/wallet/wallet-grupos';
import { colorCuenta } from '../../frontend/src/features/wallet/wallet-cuentas-logica';
import {
  asegurarGrupoOtro, construirCuentasTerceros, mensajeFuenteFallida, totalConTerceros,
} from '../../frontend/src/features/wallet/wallet-terceros-cuentas';
import { vistaPreviaAjuste } from '../../frontend/src/features/wallet/wallet-ajuste-saldo';
import { secuenciaTrasMover } from '../../frontend/src/features/wallet/wallet-cuentas-logica';
import { estadoInicialWallet, leerValorInicial, resolverCamposWallet, MAX_NOMBRE_CUENTA } from '../../frontend/src/features/cochinito/banca-wallet-form';
import type { RespuestaSaldos, SaldoEntidad } from '../../shared/types/saldos.js';

const banca = (id: string, extra: Partial<Banca> = {}): Banca => ({
  id, nombre: id, tipo: 'efectivo', saldo: 0, moneda: 'USD', descripcion: '', archivada: false, ...extra,
});

describe('los 10 tipos de cuenta', () => {
  it('son los 10 de la app, en su orden, y la lista del backend es idéntica a la compartida', () => {
    expect([...TIPOS_SHARED]).toEqual([
      'cuenta_general', 'efectivo', 'cuenta_corriente', 'tarjeta_credito', 'cuenta_ahorros', 'bono', 'seguro', 'inversion', 'prestamo', 'hipoteca',
    ]);
    expect([...TIPOS_BACKEND]).toEqual([...TIPOS_SHARED]);
    expect(DEF_TIPOS_WALLET.map(t => t.clave)).toEqual([...TIPOS_SHARED]);
  });

  it('las etiquetas coinciden con el desplegable de la app', () => {
    expect(DEF_TIPOS_WALLET.map(t => t.etiqueta)).toEqual([
      'Cuenta general', 'Efectivo', 'Cuenta corriente', 'Tarjeta de crédito', 'Cuenta de ahorros', 'Bono', 'Seguro', 'Inversión', 'Préstamo', 'Hipoteca',
    ]);
    expect(etiquetaTipoWallet('inversion')).toBe('Inversión');
  });

  it('los 6 colores medidos en la app: Efectivo, general, corriente, inversión, ahorros y Préstamo (rojo)', () => {
    expect(defTipoWallet('efectivo').color).toBe('#43A047');
    expect(defTipoWallet('cuenta_general').color).toBe('#FFB300');
    expect(defTipoWallet('cuenta_corriente').color).toBe('#6D4C41');
    expect(defTipoWallet('inversion').color).toBe('#039BE5');
    expect(defTipoWallet('cuenta_ahorros').color).toBe('#AB47BC');
    expect(defTipoWallet('prestamo').color).toBe('#D32F2F');
  });

  it('cada tipo cae en su grupo; Tarjeta, Bono, Seguro, Préstamo e Hipoteca en "Otro"', () => {
    expect(grupoDeTipoWallet('efectivo')).toBe('efectivo');
    expect(grupoDeTipoWallet('cuenta_corriente')).toBe('corriente');
    expect(grupoDeTipoWallet('cuenta_ahorros')).toBe('ahorros');
    expect(grupoDeTipoWallet('inversion')).toBe('inversiones');
    expect(grupoDeTipoWallet('cuenta_general')).toBe('general');
    for (const t of ['tarjeta_credito', 'bono', 'seguro', 'prestamo', 'hipoteca'] as const) expect(grupoDeTipoWallet(t)).toBe('otro');
  });

  it('solo los 5 grupos se guardan en grupo_wallet; "Otro" y sin tipo guardan null', () => {
    expect(grupoWalletParaGuardar('inversion')).toBe('inversiones');
    expect(grupoWalletParaGuardar('hipoteca')).toBeNull();
    expect(grupoWalletParaGuardar(null)).toBeNull();
  });

  it('esTipoWallet y tipoDeGrupo', () => {
    expect(esTipoWallet('bono')).toBe(true);
    expect(esTipoWallet('Bono')).toBe(false);
    expect(esTipoWallet(3)).toBe(false);
    expect(tipoDeGrupo('corriente')).toBe('cuenta_corriente');
    expect(tipoDeGrupo('otro')).toBe('prestamo');
  });

  it('esCuentaPrestamo (EST-25: el Préstamo no es activo financiero)', () => {
    expect(esCuentaPrestamo({ tipoWallet: 'prestamo' })).toBe(true);
    expect(esCuentaPrestamo({ tipoWallet: 'inversion' })).toBe(false);
    expect(esCuentaPrestamo({})).toBe(false);
  });
});

describe('esquemas de crear/editar cuenta con los campos nuevos', () => {
  const base = { nombre: 'Caja', tipo: 'efectivo' as const, moneda: 'USD', descripcion: null };

  it('aceptan tipo wallet válido y rechazan uno desconocido', () => {
    expect(crearBancaWalletSchema.safeParse({ ...base, tipoWallet: 'hipoteca' }).success).toBe(true);
    expect(crearBancaWalletSchema.safeParse({ ...base, tipoWallet: 'otro' }).success).toBe(false);
    expect(actualizarBancaWalletSchema.safeParse({ tipoWallet: null }).success).toBe(true);
  });

  it('el número de cuenta se recorta, "" pasa a null y tiene tope de 40', () => {
    expect(crearBancaWalletSchema.parse({ ...base, numeroCuenta: '  0102-1234 ' }).numeroCuenta).toBe('0102-1234');
    expect(crearBancaWalletSchema.parse({ ...base, numeroCuenta: '   ' }).numeroCuenta).toBeNull();
    expect(crearBancaWalletSchema.safeParse({ ...base, numeroCuenta: 'x'.repeat(41) }).success).toBe(false);
  });

  it('umbrales: se redondean a centavos, null = apagado y el mínimo debe ser menor que el máximo', () => {
    expect(crearBancaWalletSchema.parse({ ...base, saldoMinimo: 10.005 }).saldoMinimo).toBe(10.01);
    expect(crearBancaWalletSchema.safeParse({ ...base, saldoMinimo: null, saldoMaximo: null }).success).toBe(true);
    expect(crearBancaWalletSchema.safeParse({ ...base, saldoMinimo: 100, saldoMaximo: 100 }).success).toBe(false);
    expect(crearBancaWalletSchema.safeParse({ ...base, saldoMinimo: 200, saldoMaximo: 100 }).success).toBe(false);
    expect(actualizarBancaWalletSchema.safeParse({ saldoMinimo: 5, saldoMaximo: 10 }).success).toBe(true);
    expect(crearBancaWalletSchema.safeParse({ ...base, saldoMinimo: '5' }).success).toBe(false);
    expect(crearBancaWalletSchema.safeParse({ ...base, saldoMaximo: 1e13 }).success).toBe(false);
  });

  it('el nombre admite hasta 100 caracteres (HAL-08: la pantalla usa el mismo tope)', () => {
    expect(MAX_NOMBRE_CUENTA).toBe(100);
    expect(crearBancaWalletSchema.safeParse({ ...base, nombre: 'n'.repeat(100) }).success).toBe(true);
    expect(crearBancaWalletSchema.safeParse({ ...base, nombre: 'n'.repeat(101) }).success).toBe(false);
  });
});

describe('6 grupos de la pantalla Cuentas', () => {
  it('GRUPOS_CUENTAS es el orden de la app con "Otro" al final; GRUPOS conserva los 5 de siempre', () => {
    expect(GRUPOS_CUENTAS.map(g => g.clave)).toEqual(['efectivo', 'corriente', 'ahorros', 'inversiones', 'general', 'otro']);
    expect(GRUPOS.map(g => g.clave)).toEqual(['efectivo', 'corriente', 'ahorros', 'inversiones', 'general']);
  });

  it('el tipo de cuenta manda sobre el grupo guardado y el tipo de banca', () => {
    expect(grupoCuentasDeBanca(banca('a', { tipoWallet: 'prestamo', grupoWallet: 'efectivo' }))).toBe('otro');
    expect(grupoCuentasDeBanca(banca('b', { tipoWallet: null, grupoWallet: 'ahorros' }))).toBe('ahorros');
    expect(grupoCuentasDeBanca(banca('c', { tipo: 'exchange' }))).toBe('general');
  });

  it('grupoDeBanca (5 valores, para íconos y estadísticas) trata "Otro" como general sin romper a quien lo usa', () => {
    expect(grupoDeBanca(banca('a', { tipoWallet: 'seguro' }))).toBe('general');
    expect(grupoDeBanca(banca('b', { tipoWallet: 'inversion' }))).toBe('inversiones');
  });

  it('agrupa en los 6 grupos, omite vacíos y conserva el orden dentro del grupo', () => {
    const s = agruparCuentas([
      banca('p1', { tipoWallet: 'prestamo' }), banca('e1'), banca('t1', { tipoWallet: 'tarjeta_credito' }), banca('e2'), banca('i1', { tipoWallet: 'inversion' }),
    ]);
    expect(s.map(x => x.grupo.clave)).toEqual(['efectivo', 'inversiones', 'otro']);
    expect(s[0].cuentas.map(c => c.id)).toEqual(['e1', 'e2']);
    expect(s[2].cuentas.map(c => c.id)).toEqual(['p1', 't1']);
  });

  it('el color de una cuenta sin color propio sale de su tipo (Préstamo rojo) y el propio manda', () => {
    expect(colorCuenta({ color: null, tipoWallet: 'prestamo' }, 'general').color).toBe('#D32F2F');
    expect(colorCuenta({ color: '#64B5F6', tipoWallet: 'prestamo' }, 'general').color).toBe('#64B5F6');
    expect(colorCuenta({ color: null }, 'efectivo').color).toBe('#43A047');
  });
});

describe('umbrales: saldo mínimo y máximo (D-21)', () => {
  const entrada = (p = {}) => ({ minimoActivo: false, minimo: '', maximoActivo: false, maximo: '', ...p });

  it('por defecto apagados: ambos null', () => {
    expect(validarUmbrales(entrada())).toEqual({ ok: true, saldoMinimo: null, saldoMaximo: null });
    expect(validarUmbrales(entrada({ minimo: '50', maximo: '9' }))).toEqual({ ok: true, saldoMinimo: null, saldoMaximo: null });
  });

  it('encendido con 0 es válido (la app lo enciende en 0.00) y acepta coma decimal', () => {
    expect(validarUmbrales(entrada({ minimoActivo: true, minimo: '0' }))).toEqual({ ok: true, saldoMinimo: 0, saldoMaximo: null });
    expect(validarUmbrales(entrada({ maximoActivo: true, maximo: '1234,5' }))).toEqual({ ok: true, saldoMinimo: null, saldoMaximo: 1234.5 });
  });

  it('encendido sin cantidad o con texto: error; mínimo >= máximo: error; absurdo: error', () => {
    expect(validarUmbrales(entrada({ minimoActivo: true, minimo: '' })).ok).toBe(false);
    expect(validarUmbrales(entrada({ maximoActivo: true, maximo: 'abc' })).ok).toBe(false);
    expect(validarUmbrales(entrada({ minimoActivo: true, minimo: '10', maximoActivo: true, maximo: '10' })).ok).toBe(false);
    expect(validarUmbrales(entrada({ minimoActivo: true, minimo: '11', maximoActivo: true, maximo: '10' })).ok).toBe(false);
    expect(validarUmbrales(entrada({ maximoActivo: true, maximo: '1e15' })).ok).toBe(false);
  });

  it('parsearNumero', () => {
    expect(parsearNumero(' 12,5 ')).toBe(12.5);
    expect(parsearNumero('')).toBeNull();
    expect(parsearNumero('NaN')).toBeNull();
    expect(parsearNumero('Infinity')).toBeNull();
  });

  it('avisoDeUmbral: bajo el mínimo, sobre el máximo, en rango, apagado y archivada', () => {
    expect(avisoDeUmbral({ saldo: 5, saldoMinimo: 10, saldoMaximo: null, archivada: false })).toMatchObject({ tipo: 'bajo' });
    expect(avisoDeUmbral({ saldo: 10, saldoMinimo: 10, saldoMaximo: null, archivada: false })).toBeNull();
    expect(avisoDeUmbral({ saldo: 101, saldoMinimo: null, saldoMaximo: 100, archivada: false })).toMatchObject({ tipo: 'alto' });
    expect(avisoDeUmbral({ saldo: 50, saldoMinimo: 10, saldoMaximo: 100, archivada: false })).toBeNull();
    expect(avisoDeUmbral({ saldo: -1, saldoMinimo: null, saldoMaximo: null, archivada: false })).toBeNull();
    expect(avisoDeUmbral({ saldo: 0, saldoMinimo: 10, saldoMaximo: null, archivada: true })).toBeNull();
    expect(avisoDeUmbral({ saldo: 0 }  as Banca)).toBeNull();
  });
});

describe('degradación cuando la migración no está aplicada', () => {
  it('las columnas ausentes (undefined) indican "no disponible"; presentes en null indican "disponible"', () => {
    expect(cuentasSoportanTipos([banca('a')])).toBe(false);
    expect(cuentasSoportanTipos([banca('a', { tipoWallet: null })])).toBe(true);
    expect(cuentasSoportanTipos([])).toBe(true);
    expect(cuentasSoportanOrdenGlobal([banca('a')])).toBe(false);
    expect(cuentasSoportanOrdenGlobal([banca('a', { orden: null })])).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Cuentas de terceros (INI-24)
// ---------------------------------------------------------------------------------------------------------------

const saldo = (id: string, nombre: string, s: number): SaldoEntidad => ({
  entidadId: id, nombre, activo: true, facturado: 0, pagado: 0, saldo: s, adelantado: 0, adelantoDisponible: 0,
  notasCreditoDisponibles: 0, ultimaOperacion: null, cantidadFacturasPendientes: 0, antiguedadMasVieja: null,
});
const resp = (tipo: 'proveedor' | 'cliente', saldos: SaldoEntidad[]): RespuestaSaldos => ({
  tipo, saldos, totales: { facturado: 0, pagado: 0, saldo: 0, aFavor: 0, adelantado: 0, adelantoDisponible: 0 }, calculadoEn: '',
} as RespuestaSaldos);

describe('cuentas de terceros: saldo del lado de Pronoia', () => {
  it('cliente que nos debe = positivo; proveedor al que le debemos = NEGATIVO', () => {
    const t = construirCuentasTerceros({
      clientes: resp('cliente', [saldo('c1', 'Cliente Uno', 2000)]),
      proveedores: resp('proveedor', [saldo('p1', 'LUIS PRUEBA', 97650.11)]),
    });
    expect(t.cuentas.map(c => [c.nombre, c.saldoUsd])).toEqual([['Cliente Uno', 2000], ['LUIS PRUEBA', -97650.11]]);
    expect(t.totalUsd).toBe(-95650.11);
  });

  it('saldo a favor del proveedor (adelanto, negativo en su estado) = positivo para Pronoia; cliente con anticipo = negativo', () => {
    const t = construirCuentasTerceros({
      clientes: resp('cliente', [saldo('c1', 'C', -300)]),
      proveedores: resp('proveedor', [saldo('p1', 'P', -500)]),
    });
    expect(t.cuentas.find(c => c.id === 'p1')?.saldoUsd).toBe(500);
    expect(t.cuentas.find(c => c.id === 'c1')?.saldoUsd).toBe(-300);
  });

  it('omite saldos en cero (< medio centavo) y descarta los no numéricos sin sumarlos', () => {
    const t = construirCuentasTerceros({
      clientes: resp('cliente', [saldo('c1', 'Cero', 0.004), saldo('c2', 'Roto', NaN), saldo('c3', 'Ok', 10.1)]),
      proveedores: resp('proveedor', []),
    });
    expect(t.cuentas.map(c => c.id)).toEqual(['c3']);
    expect(t.descartados).toBe(1);
  });

  it('la suma va a centavos sin error de coma flotante', () => {
    const t = construirCuentasTerceros({
      clientes: resp('cliente', [saldo('a', 'A', 0.1), saldo('b', 'B', 0.2)]),
      proveedores: resp('proveedor', []),
    });
    expect(t.totalUsd).toBe(0.3);
  });

  it('una fuente ausente (sin permiso o con error) se declara faltante y NO aporta saldos', () => {
    const solo = construirCuentasTerceros({ clientes: null, proveedores: resp('proveedor', [saldo('p1', 'P', 10)]) });
    expect(solo.fuentesFaltantes).toEqual(['cliente']);
    expect(solo.cuentas).toHaveLength(1);
    const ninguna = construirCuentasTerceros({ clientes: null, proveedores: null });
    expect(ninguna).toMatchObject({ cuentas: [], totalUsd: 0, fuentesFaltantes: ['cliente', 'proveedor'] });
  });

  it('cada fila enlaza al estado de cuenta del tercero y su clave distingue cliente de proveedor con el mismo id', () => {
    const t = construirCuentasTerceros({
      clientes: resp('cliente', [saldo('x', 'Mismo', 5)]),
      proveedores: resp('proveedor', [saldo('x', 'Mismo', 5)]),
    });
    expect(t.cuentas.map(c => c.clave).sort()).toEqual(['cliente:x', 'proveedor:x']);
    expect(t.cuentas.map(c => c.ruta).sort()).toEqual(['/clientes/x/estado-cuenta', '/proveedores/x/estado-cuenta']);
  });

  it('no muta las respuestas recibidas', () => {
    const c = resp('cliente', [saldo('b', 'B', 1), saldo('a', 'A', 2)]);
    construirCuentasTerceros({ clientes: c, proveedores: null });
    expect(c.saldos.map(s => s.entidadId)).toEqual(['b', 'a']);
  });

  it('asegurarGrupoOtro agrega "Otro" solo si hay terceros y no existe; no muta', () => {
    const secciones = agruparCuentas([banca('e1')]);
    expect(asegurarGrupoOtro(secciones, false).map(s => s.grupo.clave)).toEqual(['efectivo']);
    expect(asegurarGrupoOtro(secciones, true).map(s => s.grupo.clave)).toEqual(['efectivo', 'otro']);
    expect(secciones).toHaveLength(1);
    const conOtro = agruparCuentas([banca('p', { tipoWallet: 'prestamo' })]);
    expect(asegurarGrupoOtro(conOtro, true)).toHaveLength(1);
  });

  it('totalConTerceros suma a centavos y mensajeFuenteFallida nombra la fuente', () => {
    expect(totalConTerceros(161977.37, -0.01)).toBe(161977.36);
    expect(totalConTerceros(0.1, 0.2)).toBe(0.3);
    expect(mensajeFuenteFallida('cliente')).toContain('clientes');
    expect(mensajeFuenteFallida('proveedor')).toContain('proveedores');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Formulario de cuenta
// ---------------------------------------------------------------------------------------------------------------

describe('formulario de cuenta: qué se envía', () => {
  const est = (p = {}) => ({ ...estadoInicialWallet(null), ...p });

  it('estado inicial: sin tipo, umbrales apagados; al editar toma los valores de la cuenta', () => {
    expect(estadoInicialWallet(null)).toMatchObject({ tipoWallet: '', minimoActivo: false, maximoActivo: false, numeroCuenta: '' });
    expect(estadoInicialWallet(banca('a', { tipoWallet: 'bono', numeroCuenta: '123', saldoMinimo: 0, saldoMaximo: 50.5 })))
      .toMatchObject({ tipoWallet: 'bono', numeroCuenta: '123', minimoActivo: true, minimo: '0', maximoActivo: true, maximo: '50.5' });
  });

  it('con tipo elegido guarda tipo y su grupo (null para "Otro"); sin tipo no toca el grupo', () => {
    const a = resolverCamposWallet(est({ tipoWallet: 'inversion' }), { creando: true, disponible: true });
    expect(a).toMatchObject({ ok: true, campos: { tipoWallet: 'inversion', grupoWallet: 'inversiones' } });
    const b = resolverCamposWallet(est({ tipoWallet: 'seguro' }), { creando: true, disponible: true });
    expect(b.ok && b.campos.grupoWallet).toBeNull();
    const c = resolverCamposWallet(est(), { creando: false, disponible: true });
    expect(c.ok && 'grupoWallet' in c.campos).toBe(false);
  });

  it('número de cuenta vacío = null; con texto va recortado', () => {
    const a = resolverCamposWallet(est({ numeroCuenta: '  ' }), { creando: false, disponible: true });
    expect(a.ok && a.campos.numeroCuenta).toBeNull();
    const b = resolverCamposWallet(est({ numeroCuenta: ' 0102 ' }), { creando: false, disponible: true });
    expect(b.ok && b.campos.numeroCuenta).toBe('0102');
  });

  it('sin la migración no se envía ningún campo nuevo (pero el valor inicial se valida igual)', () => {
    const r = resolverCamposWallet(est({ tipoWallet: 'bono', numeroCuenta: '1', minimoActivo: true, minimo: '1' }), { creando: true, disponible: false });
    expect(r).toEqual({ ok: true, campos: {}, valorInicial: null });
  });

  it('umbrales inválidos detienen el guardado con su mensaje', () => {
    expect(resolverCamposWallet(est({ minimoActivo: true, minimo: '' }), { creando: false, disponible: true }).ok).toBe(false);
  });

  it('valor inicial: vacío o 0 = sin apertura; positivo = apertura; negativo, texto o >2 decimales = error', () => {
    expect(leerValorInicial('')).toEqual({ ok: true, valor: null });
    expect(leerValorInicial('0')).toEqual({ ok: true, valor: null });
    expect(leerValorInicial('1500,25')).toEqual({ ok: true, valor: 1500.25 });
    expect(leerValorInicial('-1').ok).toBe(false);
    expect(leerValorInicial('abc').ok).toBe(false);
    expect(leerValorInicial('1.005').ok).toBe(false);
    expect(leerValorInicial('1e13').ok).toBe(false);
  });

  it('al editar el valor inicial se ignora (el saldo se corrige con "Ajustar saldo")', () => {
    const r = resolverCamposWallet(est({ valorInicial: '999' }), { creando: false, disponible: true });
    expect(r.ok && r.valorInicial).toBeNull();
  });

  it('un valor inicial inválido detiene el guardado al crear', () => {
    expect(resolverCamposWallet(est({ valorInicial: '-5' }), { creando: true, disponible: true }).ok).toBe(false);
  });
});

describe('ajuste: vista previa con cuentas de deuda y secuencia completa de orden', () => {
  it('vistaPreviaAjuste: negativo rechazado salvo en cuentas de deuda; tarjeta -300 -> -250 es un ingreso de 50', () => {
    expect(vistaPreviaAjuste(0, '-10')).toMatchObject({ ok: false });
    expect(vistaPreviaAjuste(0, '-10', false)).toMatchObject({ ok: false });
    expect(vistaPreviaAjuste(-300, '-250', true)).toEqual({ ok: true, tipo: 'ingreso', monto: 50, objetivo: -250 });
    expect(vistaPreviaAjuste(-300, '-1e13', true).ok).toBe(false);
  });

  it('secuenciaTrasMover devuelve SIEMPRE todas las cuentas que se ven, con el movimiento aplicado, sin mutar', () => {
    const cuentas = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    expect(secuenciaTrasMover(cuentas, 'c', -1)).toEqual(['a', 'c', 'b', 'd']);
    expect(secuenciaTrasMover(cuentas, 'a', 1)).toEqual(['b', 'a', 'c', 'd']);
    expect(secuenciaTrasMover(cuentas, 'a', -1)).toEqual(['a', 'b', 'c', 'd']);
    expect(secuenciaTrasMover(cuentas, 'd', 5)).toEqual(['a', 'b', 'c', 'd']);
    expect(secuenciaTrasMover(cuentas, 'zzz', 1)).toEqual(['a', 'b', 'c', 'd']);
    expect(cuentas.map(c => c.id)).toEqual(['a', 'b', 'c', 'd']);
  });
});
