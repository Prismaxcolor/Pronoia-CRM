import { localOperacion } from '../../lib/operacion-galpon';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '../../hooks/use-auth-context';
import {
  PrefsWalletContext, SeleccionCuentasContext, alternarId, alternarVariasEnSeleccion, claveSeleccionWallet,
  clavePrefsWallet, esModoMultiple, estadoTrasCambio, leerPrefs, leerSeleccion, mantenerCuenta, serializarSeleccion, tocarCuenta,
  type EstadoSeleccion, type PrefsGuardadas, type PrefsWallet, type SeleccionCuentas,
} from './wallet-prefs';

function leerDeNavegador<T>(clave: string, leer: (texto: string | null) => T): T {
  try {
    return leer(localOperacion.getItem(clave));
  } catch {
    return leer(null);
  }
}

function guardarEnNavegador(clave: string, texto: string): void {
  try {
    localOperacion.setItem(clave, texto);
  } catch {
    // Sin almacenamiento (modo privado, bloqueado): la preferencia vale solo mientras la pantalla esté abierta.
  }
}

interface EstadoConClave extends EstadoSeleccion {
  clave: string;
}

const estadoInicial = (clave: string): EstadoConClave => ({ clave, ids: leerDeNavegador(clave, leerSeleccion), multipleForzado: false });

/** Selección global de cuentas de la persona: se guarda por usuario y vive en todo el marco de la Wallet. */
function useSeleccionProvista(usuarioId: string | undefined): SeleccionCuentas {
  const clave = claveSeleccionWallet(usuarioId);
  const [guardado, setGuardado] = useState<EstadoConClave>(() => estadoInicial(clave));
  // Si cambia la persona (cierre de sesión e ingreso de otra) se relee su selección: no se arrastra la de la anterior.
  let estado = guardado;
  if (guardado.clave !== clave) {
    estado = estadoInicial(clave);
    setGuardado(estado);
  }

  // `cambio` recibe el estado actual y devuelve los ids nuevos (y, si hace falta, si se fuerza el modo múltiple).
  const cambiar = useCallback((cambio: (actual: EstadoSeleccion) => { ids: readonly string[]; forzar?: boolean }) => {
    setGuardado(actual => {
      const { ids, forzar } = cambio(actual);
      const nuevo = { clave, ...estadoTrasCambio(actual, ids, forzar) };
      guardarEnNavegador(clave, serializarSeleccion(nuevo.ids));
      return nuevo;
    });
  }, [clave]);

  const modoMultiple = esModoMultiple(estado);
  const { ids } = estado;

  return useMemo<SeleccionCuentas>(() => ({
    seleccionadas: new Set(ids),
    esSeleccionGlobal: ids.length > 0,
    modoMultiple,
    alternar: id => cambiar(a => ({ ids: alternarId(a.ids, id) })),
    alternarVarias: lista => cambiar(a => ({ ids: alternarVariasEnSeleccion(a.ids, lista) })),
    establecer: lista => cambiar(() => ({ ids: [...new Set(lista)] })),
    limpiar: () => cambiar(() => ({ ids: [] })),
    tocar: id => cambiar(a => ({ ids: tocarCuenta(a.ids, id, esModoMultiple(a)) })),
    mantener: id => cambiar(a => ({ ids: mantenerCuenta(a.ids, id), forzar: true })),
  }), [ids, modoMultiple, cambiar]);
}

/** Carga y guarda las preferencias y la selección de cuentas de la persona que inició sesión en la Wallet nueva. */
function WalletPrefsProvider({ children }: { children: ReactNode }) {
  const { usuario } = useAuth();
  const clave = clavePrefsWallet(usuario?.id);
  const [prefs, setPrefs] = useState<PrefsGuardadas>(() => leerDeNavegador(clave, leerPrefs));
  const seleccion = useSeleccionProvista(usuario?.id);

  const cambiar = useCallback((cambio: (p: PrefsGuardadas) => PrefsGuardadas) => {
    setPrefs(actual => {
      const nuevo = cambio(actual);
      guardarEnNavegador(clave, JSON.stringify(nuevo));
      return nuevo;
    });
  }, [clave]);

  const valor = useMemo<PrefsWallet>(() => ({
    ocultarCantidades: prefs.ocultarCantidades,
    alternarOcultarCantidades: () => cambiar(p => ({ ...p, ocultarCantidades: !p.ocultarCantidades })),
    gruposColapsados: new Set(prefs.gruposColapsados),
    alternarGrupoColapsado: clave => cambiar(p => ({ ...p, gruposColapsados: alternarId(p.gruposColapsados, clave) })),
  }), [prefs, cambiar]);

  return (
    <PrefsWalletContext.Provider value={valor}>
      <SeleccionCuentasContext.Provider value={seleccion}>{children}</SeleccionCuentasContext.Provider>
    </PrefsWalletContext.Provider>
  );
}

export default WalletPrefsProvider;
