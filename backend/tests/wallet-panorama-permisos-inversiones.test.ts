import { describe, it, expect } from 'vitest';
import {
  PERMISO_INVERSIONES as PERMISO_BE,
} from '../src/utils/panorama-permisos';
import { PERMISOS_POR_ROL, RECURSOS as RECURSOS_BE, tienePermiso as tienePermisoBe, type Accion, type Recurso } from '../src/utils/permisos';
import { PERMISOS_POR_ROL as PERMISOS_POR_ROL_SH, RECURSOS as RECURSOS_SH } from '../../shared/types/usuario';
import {
  PERMISO_INVERSIONES as PERMISO_FE, PERMISO_POR_SECCION, hayAlgunaSeccionPermitida, permisosDelPanorama, puedeVerTerceros,
} from '../../frontend/src/features/wallet/panorama/panorama-permisos';
import {
  actualizarInversionSchema, crearInversionSchema, esFechaValoracionValida,
} from '../src/schemas/panorama';
import {
  mapInversion, parchePorActualizacion, totalInversionesUsd,
} from '../src/utils/panorama-inversiones';
import {
  diasDesde, estaDesactualizada, parsearMontoUsd, resumirInversiones, validarFormularioInversion,
} from '../../frontend/src/features/wallet/panorama/panorama-inversiones';
import type { Inversion } from '../../shared/types/panorama.js';

const permisosDeRol = (rol: keyof typeof PERMISOS_POR_ROL) => (r: Recurso, a: Accion) => tienePermisoBe(PERMISOS_POR_ROL[rol], r, a);
const inv = (valorUsd: number, fecha = '2026-11-01'): Inversion => ({
  id: 'x', nombre: 'n', tipoActivo: 'BTC', valorUsd, nota: null, fechaValoracion: fecha, creadoEn: '', actualizadoEn: '',
});
const HOY = '2026-11-20';

describe('Panorama: acceso exclusivo de superadmin', () => {
  it('el espejo del frontend coincide con el del backend', () => {
    expect(PERMISO_FE).toEqual(PERMISO_BE);
  });

  it('por defecto SOLO el superadmin tiene el permiso panorama (las 4 acciones)', () => {
    for (const accion of ['ver', 'crear', 'editar', 'eliminar'] as const) {
      expect(tienePermisoBe(PERMISOS_POR_ROL.superadmin, 'panorama', accion)).toBe(true);
      expect(tienePermisoBe(PERMISOS_POR_ROL.administracion, 'panorama', accion)).toBe(false);
      expect(tienePermisoBe(PERMISOS_POR_ROL.trabajador, 'panorama', accion)).toBe(false);
    }
  });

  it('el catálogo existe en backend y en shared, y ningún rol existente cambió salvo el superadmin (+4 de panorama)', () => {
    expect(RECURSOS_BE).toContain('panorama');
    expect(RECURSOS_SH).toEqual(RECURSOS_BE);
    for (const rol of ['superadmin', 'administracion', 'trabajador'] as const) {
      const sinPanorama = (l: { recurso: string }[]) => l.filter(p => p.recurso !== 'panorama');
      expect(sinPanorama(PERMISOS_POR_ROL_SH[rol])).toEqual(sinPanorama(PERMISOS_POR_ROL[rol]));
    }
    expect(PERMISOS_POR_ROL.superadmin.filter(p => p.recurso === 'panorama')).toHaveLength(4);
  });

  it('rol por defecto: superadmin ve todo; administracion y trabajador NO ven nada del Panorama aunque tengan cajas/terceros/inventario', () => {
    const sup = permisosDelPanorama('superadmin', permisosDeRol('superadmin'));
    expect(Object.values(sup).every(Boolean)).toBe(true);
    for (const rol of ['administracion', 'trabajador'] as const) {
      const p = permisosDelPanorama(rol, permisosDeRol(rol));
      expect(p.acceso).toBe(false);
      expect(Object.values(p).some(Boolean)).toBe(false);
      expect(hayAlgunaSeccionPermitida(p)).toBe(false);
      expect(puedeVerTerceros(p)).toBe(false);
    }
  });

  it('sin sesión no se muestra nada', () => {
    const nada = permisosDelPanorama(undefined, () => true);
    expect(hayAlgunaSeccionPermitida(nada)).toBe(false);
    expect(puedeVerTerceros(nada)).toBe(false);
  });

  it.each(['administracion', 'trabajador'] as const)('ignora las concesiones antiguas de Panorama para %s', rol => {
    const p = permisosDelPanorama(rol, () => true);
    expect(p.acceso).toBe(false);
    expect(p.inversiones).toBe(false);
    expect(p.mesa).toBe(false);
    expect(Object.values(p).some(Boolean)).toBe(false);
  });

  it('cada fuente conserva su comprobación de permisos con acceso de superadmin', () => {
    const solo = permisosDelPanorama('superadmin', (r, a) => r === 'panorama' && a === 'ver');
    expect(solo).toMatchObject({ acceso: true, inversiones: true, cajas: false, proveedores: false, clientes: false, mesa: false, inventario: false });
    const con = permisosDelPanorama('superadmin', (r, a) => a === 'ver' && (r === 'panorama' || r === 'proveedores'));
    expect(con).toMatchObject({ acceso: true, proveedores: true, clientes: false });
    expect(puedeVerTerceros(con)).toBe(true);
  });

  it('cada sección apunta al mismo permiso que su endpoint', () => {
    expect(PERMISO_POR_SECCION.proveedores).toEqual({ recurso: 'proveedores', accion: 'ver' });
    expect(PERMISO_POR_SECCION.inventario).toEqual({ recurso: 'facturacion', accion: 'ver' });
    expect(PERMISO_POR_SECCION.mesa).toEqual({ recurso: 'mesa_cambio', accion: 'ver' });
    expect(PERMISO_POR_SECCION.inversiones).toEqual({ recurso: 'panorama', accion: 'ver' });
  });

  it('las acciones de inversiones usan solo el recurso panorama', () => {
    expect(Object.values(PERMISO_BE).every(p => p.recurso === 'panorama')).toBe(true);
    expect(PERMISO_BE.archivar.accion).toBe('eliminar');
  });
});

describe('Panorama: esquema de inversiones (backend)', () => {
  const base = { nombre: ' Bitcoin ', tipoActivo: ' btc ', valorUsd: 1250.456, fechaValoracion: '2026-11-18', nota: '  ' };

  it('normaliza: recorta, pasa el tipo a mayúsculas, redondea a centavos y vacía la nota', () => {
    const r = crearInversionSchema.parse(base);
    expect(r).toEqual({ nombre: 'Bitcoin', tipoActivo: 'BTC', valorUsd: 1250.46, fechaValoracion: '2026-11-18', nota: null });
  });

  it.each([
    ['nombre vacío', { nombre: '   ' }],
    ['tipo vacío', { tipoActivo: '' }],
    ['tipo con símbolos', { tipoActivo: 'B$C' }],
    ['tipo muy largo', { tipoActivo: 'X'.repeat(21) }],
    ['valor negativo', { valorUsd: -1 }],
    ['valor NaN', { valorUsd: NaN }],
    ['valor infinito', { valorUsd: Infinity }],
    ['valor como texto', { valorUsd: '100' }],
    ['valor enorme', { valorUsd: 1e12 }],
    ['fecha mal formada', { fechaValoracion: '18/11/2026' }],
    ['fecha inexistente', { fechaValoracion: '2026-02-30' }],
    ['fecha futura', { fechaValoracion: '2999-01-01' }],
    ['nota larga', { nota: 'x'.repeat(501) }],
  ])('rechaza %s', (_n, cambio) => {
    expect(crearInversionSchema.safeParse({ ...base, ...cambio }).success).toBe(false);
  });

  it('acepta valor cero (inversión liquidada) y valor máximo', () => {
    expect(crearInversionSchema.safeParse({ ...base, valorUsd: 0 }).success).toBe(true);
    expect(crearInversionSchema.safeParse({ ...base, valorUsd: 999_999_999_999 }).success).toBe(true);
  });

  it('actualizar: valor y fecha van juntos y no se acepta un cuerpo vacío', () => {
    expect(actualizarInversionSchema.safeParse({ valorUsd: 10 }).success).toBe(false);
    expect(actualizarInversionSchema.safeParse({ fechaValoracion: '2026-11-18' }).success).toBe(false);
    expect(actualizarInversionSchema.safeParse({}).success).toBe(false);
    expect(actualizarInversionSchema.safeParse({ valorUsd: 10, fechaValoracion: '2026-11-18' }).success).toBe(true);
    expect(actualizarInversionSchema.safeParse({ nombre: 'Nuevo nombre' }).success).toBe(true);
  });

  it('actualizar: la nota ausente no cambia, la vacía la borra', () => {
    const sinNota = actualizarInversionSchema.parse({ nombre: 'A' });
    expect(sinNota.nota).toBeUndefined();
    expect(actualizarInversionSchema.parse({ nombre: 'A', nota: '' }).nota).toBeNull();
  });

  it('esFechaValoracionValida con "ahora" fijo', () => {
    const ahora = Date.parse('2026-11-20T12:00:00Z');
    expect(esFechaValoracionValida('2026-11-20', ahora)).toBe(true);
    expect(esFechaValoracionValida('2026-11-21', ahora)).toBe(true); // margen de zona horaria
    expect(esFechaValoracionValida('2026-11-22', ahora)).toBe(false);
    expect(esFechaValoracionValida('2024-02-29', ahora)).toBe(true);
    expect(esFechaValoracionValida('2025-02-29', ahora)).toBe(false);
  });

  it('parchePorActualizacion solo incluye lo enviado y no muta la entrada', () => {
    const entrada = actualizarInversionSchema.parse({ valorUsd: 10, fechaValoracion: '2026-11-18' });
    const copia = JSON.stringify(entrada);
    expect(parchePorActualizacion(entrada, 'u1')).toEqual({ actualizado_por: 'u1', valor_usd: 10, fecha_valoracion: '2026-11-18' });
    expect(JSON.stringify(entrada)).toBe(copia);
  });

  it('mapInversion convierte la fila (numeric llega como texto)', () => {
    expect(mapInversion({ id: 'i', nombre: 'Oro', tipo_activo: 'ORO', valor_usd: '1234.50', nota: null, fecha_valoracion: '2026-11-18T00:00:00', created_at: 'a', updated_at: 'b' }))
      .toEqual({ id: 'i', nombre: 'Oro', tipoActivo: 'ORO', valorUsd: 1234.5, nota: null, fechaValoracion: '2026-11-18', creadoEn: 'a', actualizadoEn: 'b' });
  });

  it('totalInversionesUsd suma centavos exactos e ignora no finitos', () => {
    expect(totalInversionesUsd([inv(0.1), inv(0.2)])).toBe(0.3);
    expect(totalInversionesUsd([inv(10), inv(NaN)])).toBe(10);
    expect(totalInversionesUsd([])).toBe(0);
  });
});

describe('Panorama: inversiones en el frontend', () => {
  it('parsearMontoUsd lee es-VE y rechaza basura', () => {
    expect(parsearMontoUsd('1.234,56')).toBe(1234.56);
    expect(parsearMontoUsd('1234,5')).toBe(1234.5);
    expect(parsearMontoUsd('1234.56')).toBe(1234.56);
    expect(parsearMontoUsd('1.234')).toBe(1234);
    expect(parsearMontoUsd('$ 500')).toBe(500);
    expect(parsearMontoUsd('0')).toBe(0);
    for (const malo of ['', 'abc', '-5', '1,2,3', '12e3', '1.2.3,4x', '..']) expect(parsearMontoUsd(malo)).toBeNull();
  });

  it('diasDesde y desactualización con "hoy" fijo', () => {
    expect(diasDesde('2026-11-06', HOY)).toBe(14);
    expect(diasDesde('2026-12-01', HOY)).toBe(0);
    expect(diasDesde('basura', HOY)).toBeNull();
    expect(estaDesactualizada({ fechaValoracion: '2026-11-06' }, HOY)).toBe(false);
    expect(estaDesactualizada({ fechaValoracion: '2026-11-05' }, HOY)).toBe(true);
  });

  it('resumirInversiones: total a centavos, desactualizadas y fecha más antigua', () => {
    const r = resumirInversiones([inv(0.1, '2026-11-19'), inv(0.2, '2026-10-01'), inv(NaN, '2026-11-20')], HOY);
    expect(r).toEqual({ totalUsd: 0.3, cantidad: 3, desactualizadas: 1, fechaMasAntigua: '2026-10-01' });
    expect(resumirInversiones([], HOY)).toEqual({ totalUsd: 0, cantidad: 0, desactualizadas: 0, fechaMasAntigua: null });
  });

  it('validarFormularioInversion: acepta un formulario correcto y normaliza', () => {
    const r = validarFormularioInversion({ nombre: ' Bitcoin ', tipoActivo: 'btc', valorTexto: '1.250,456', fechaValoracion: HOY, nota: ' hola ' }, HOY);
    expect(r.errores).toEqual({});
    expect(r.valor).toEqual({ nombre: 'Bitcoin', tipoActivo: 'BTC', valorUsd: 1250.46, fechaValoracion: HOY, nota: 'hola' });
  });

  it('validarFormularioInversion: marca cada campo inválido y no devuelve valor', () => {
    const r = validarFormularioInversion({ nombre: '', tipoActivo: '$$', valorTexto: 'x', fechaValoracion: '2027-01-01', nota: 'n'.repeat(501) }, HOY);
    expect(Object.keys(r.errores).sort()).toEqual(['fechaValoracion', 'nombre', 'nota', 'tipoActivo', 'valorTexto']);
    expect(r.valor).toBeUndefined();
  });
});
