import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AsignacionMovimiento } from '@shared/types/entidades-wallet.js';
import { esFalloEtiquetas, obtenerAsignacionesRango } from '../../../services/entidades-wallet-service';
import { escucharAsignaciones } from './asignaciones-eventos';
import { fusionarAsignaciones, lecturaVigente, type MapaAsignaciones } from './etiquetas-logica';

/** Páginas de 200 movimientos que se piden como máximo por consulta (2.000 movimientos): acota el trabajo y la memoria. */
export const MAX_PAGINAS_ASIGNACIONES = 10;
const TAMANO_PAGINA = 200;
/** El servidor acepta hasta 50 cuentas en el filtro; con más se pide sin filtro de cuentas (el cliente ya filtra). */
const MAX_CUENTAS_FILTRO = 50;

interface Estado {
  mapa: MapaAsignaciones;
  /** Se leyó TODO el rango (ninguna página quedó sin pedir): solo entonces se puede decir "Sin identificar". */
  completo: boolean;
  /** false = las etiquetas no están disponibles (migración pendiente, sin red, sin permiso, 429): la pantalla funciona sin chips. */
  disponible: boolean;
  /** Consulta a la que pertenece esta lectura (período + cuentas) y versión de la lista de movimientos. */
  clave: string;
  version: unknown;
}

const VACIA: Estado = { mapa: new Map(), completo: false, disponible: false, clave: '', version: undefined };

/**
 * Personas de los movimientos del período de Registros: UNA petición por tanda de 200 movimientos (no por fila). Si algo
 * falla (incluido un 429), Registros sigue igual, sin chips. `version` cambia cuando la lista se recarga (se vuelve a leer).
 * Mientras llega una lectura nueva NO se usa la anterior: el mapa va vacío y `completo` en false, así que no se afirma
 * «Sin identificar» con datos de otro período ni anteriores a guardar. Lo recién asignado se aplica al instante por aviso interno.
 */
export function useAsignacionesRegistros(desde: string, hasta: string, cuentas: readonly string[], version: unknown, activo: boolean) {
  const [estado, setEstado] = useState<Estado>(VACIA);
  const claveCuentas = cuentas.length > 0 && cuentas.length <= MAX_CUENTAS_FILTRO ? cuentas.join(',') : '';
  const clave = `${desde}|${hasta}|${claveCuentas}`;
  // Asignaciones confirmadas MIENTRAS corre una lectura (la lectura pudo salir antes de guardarse): se suman al terminar.
  const llegadasDurante = useRef<AsignacionMovimiento[]>([]);

  useEffect(() => {
    if (!activo) return;
    let vigente = true;
    llegadasDurante.current = [];
    const terminar = (e: Omit<Estado, 'clave' | 'version'>) => setEstado({ ...e, mapa: fusionarAsignaciones(e.mapa, llegadasDurante.current), clave, version });
    (async () => {
      let mapa: MapaAsignaciones = new Map();
      let desplazamiento = 0;
      for (let pagina = 0; pagina < MAX_PAGINAS_ASIGNACIONES; pagina += 1) {
        const r = await obtenerAsignacionesRango({
          desde, hasta, bancaIds: claveCuentas ? claveCuentas.split(',') : undefined, limite: TAMANO_PAGINA, desplazamiento,
        });
        if (!vigente) return;
        if (esFalloEtiquetas(r)) { terminar(pagina === 0 ? { mapa: new Map(), completo: false, disponible: false } : { mapa, completo: false, disponible: true }); return; }
        mapa = fusionarAsignaciones(mapa, r.asignaciones);
        if (r.siguiente == null) { terminar({ mapa, completo: true, disponible: true }); return; }
        desplazamiento = r.siguiente;
      }
      if (vigente) terminar({ mapa, completo: false, disponible: true });
    })();
    return () => { vigente = false; };
  }, [desde, hasta, claveCuentas, clave, version, activo]);

  /** Aplica en pantalla lo que acaba de decidirse (sin volver a pedir todo). */
  const aplicar = useCallback((nuevas: readonly AsignacionMovimiento[]) => {
    setEstado(e => ({ ...e, mapa: fusionarAsignaciones(e.mapa, nuevas) }));
  }, []);

  useEffect(() => escucharAsignaciones(nuevas => { llegadasDurante.current = [...llegadasDurante.current, ...nuevas]; aplicar(nuevas); }), [aplicar]);

  const vigente = activo ? lecturaVigente(estado, clave, version, VACIA) : VACIA;
  return useMemo(() => ({ mapa: vigente.mapa, completo: vigente.completo, disponible: vigente.disponible, aplicar }), [vigente, aplicar]);
}
