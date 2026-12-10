import { useEffect } from 'react';
import type { PesajeBorradorContextType } from '../../hooks/use-pesaje-borrador-context';
import { sanearBorradorPesaje } from './pesaje-saneo';
import type { usePesajeDatos } from './use-pesaje-datos';

type Datos = ReturnType<typeof usePesajeDatos>;

/** Una lista incompleta no demuestra que un registro haya sido eliminado. Conserva lo capturado. */
export function useSaneoBorradorPesaje(ctx: PesajeBorradorContextType, datos: Datos) {
  const { borrador, saneoPendiente, finalizarSaneo } = ctx;
  const { tipo, materiales, loteFilas, almacenOrigenId, almacenDestinoId, entidadId } = borrador;
  const { catalogosListos, almacenesListos, taras, productos, lotes, almacenes, proveedores, clientes } = datos;

  useEffect(() => {
    if (!saneoPendiente || !catalogosListos || !almacenesListos) return;
    const r = sanearBorradorPesaje({
      tipo, materiales, loteFilas, almacenOrigenId, almacenDestinoId, entidadId,
      taras, productos, lotes, almacenes, proveedores, clientes,
    });
    finalizarSaneo(r.mensaje ? 'Se conservó tu borrador. Algunas selecciones no aparecen en los catálogos cargados. Revísalas antes de generar el ticket.' : null);
  }, [saneoPendiente, catalogosListos, almacenesListos, taras, productos, lotes, almacenes, proveedores, clientes, tipo, materiales, loteFilas, almacenOrigenId, almacenDestinoId, entidadId, finalizarSaneo]);
}
