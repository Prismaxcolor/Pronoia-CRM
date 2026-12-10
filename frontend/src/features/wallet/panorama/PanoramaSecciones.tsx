import type { Banca } from '@shared/types/index.js';
import { useAuth } from '../../../hooks/use-auth-context';
import { useWalletPrefsOpcional } from '../wallet-prefs';
import SeccionInventario from './SeccionInventario';
import SeccionInversiones from './SeccionInversiones';
import SeccionMesa from './SeccionMesa';
import SeccionTerceros from './SeccionTerceros';
import TarjetaPatrimonio from './TarjetaPatrimonio';
import { resumirInventario } from './panorama-inventario';
import { resumirInversiones } from './panorama-inversiones';
import { resumirMesa } from './panorama-mesa';
import {
  resumirPatrimonio, terminoCajas, terminoInventario, terminoInversiones, terminoMesa, terminosTerceros,
  type EstadoFuente,
} from './panorama-patrimonio';
import { hayAlgunaSeccionPermitida, permisosDelPanorama, puedeVerTerceros } from './panorama-permisos';
import { construirTerceros } from './panorama-terceros';
import { usePanoramaDatos, type EstadoCarga } from './usePanoramaDatos';
import { hoyNegocio } from '../../../lib/fecha-negocio';

interface Props {
  /** Selección global de cuentas: se acepta por compatibilidad pero NO filtra el patrimonio (las cajas las muestran los mosaicos de Inicio). */
  seleccionadas?: ReadonlySet<string>;
}

const aEstado = (e: EstadoCarga<unknown>): EstadoFuente => e.estado;

/** Panorama total: resumen de patrimonio y secciones independientes (terceros, mesa de cambio, inversiones, inventario).
 *  Las cajas las muestran los mosaicos de Inicio; aquí solo entran al resumen. Cada sección carga y falla sola. */
// La selección se recibe por contrato con Inicio pero no se usa a propósito (ver Props).
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export default function PanoramaSecciones(_props: Props) {
  const { tienePermiso, usuario } = useAuth();
  const { ocultarCantidades: ocultar } = useWalletPrefsOpcional();
  const permisos = permisosDelPanorama(usuario?.rol, tienePermiso);
  const datos = usePanoramaDatos(permisos);
  const esSuperadmin = usuario?.rol === 'superadmin';

  if (!hayAlgunaSeccionPermitida(permisos)) return null;

  const cuentas: readonly Banca[] | null = datos.cajas.estado === 'listo' ? datos.cajas.dato : null;
  const terceros = construirTerceros({
    proveedores: datos.proveedores.estado === 'listo' ? datos.proveedores.dato : null,
    clientes: datos.clientes.estado === 'listo' ? datos.clientes.dato : null,
  });
  const inv = datos.inversiones;
  const inversionesListas = inv.estado === 'listo' && !inv.dato.sinMigracion ? inv.dato : null;
  const estadoInversiones: EstadoFuente = inv.estado === 'listo' && inv.dato.sinMigracion ? 'sinDatos' : aEstado(inv);
  const [porCobrar, porPagar] = terminosTerceros({
    proveedores: aEstado(datos.proveedores), clientes: aEstado(datos.clientes), terceros, sinOcultos: !esSuperadmin,
  });
  const patrimonio = resumirPatrimonio([
    terminoCajas({
      estado: aEstado(datos.cajas), cuentas: cuentas ?? [], tasaBsPorUsd: datos.tasas.tasas.binance?.tasa ?? null,
      tasaCargando: datos.tasas.cargando, soloCuentasAsignadas: !esSuperadmin,
    }),
    porCobrar,
    porPagar,
    terminoMesa(aEstado(datos.mesa), datos.mesa.estado === 'listo' ? resumirMesa(datos.mesa.dato, cuentas) : null),
    terminoInversiones(estadoInversiones, inversionesListas ? resumirInversiones(inversionesListas.inversiones, hoyNegocio()) : null),
    terminoInventario(aEstado(datos.inventario), datos.inventario.estado === 'listo' ? resumirInventario(datos.inventario.dato) : null, !esSuperadmin),
  ]);

  return (
    <div>
      <TarjetaPatrimonio resumen={patrimonio} ocultar={ocultar} />
      {puedeVerTerceros(permisos) && <SeccionTerceros proveedores={datos.proveedores} clientes={datos.clientes} ocultar={ocultar} />}
      {permisos.mesa && <SeccionMesa mesa={datos.mesa} cuentas={cuentas} ocultar={ocultar} />}
      {permisos.inversiones && <SeccionInversiones inversiones={datos.inversiones} ocultar={ocultar} tienePermiso={tienePermiso} />}
      {permisos.inventario && <SeccionInventario costos={datos.inventario} ocultar={ocultar} />}
    </div>
  );
}
