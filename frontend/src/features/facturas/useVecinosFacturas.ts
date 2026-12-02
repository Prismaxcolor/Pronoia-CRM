import { useLocation } from 'react-router-dom';
import { vecinosEnSecuencia, type DestinoVecino, type VecinosDocumento } from '../../lib/navegacion-documentos';
import type { TipoFactura } from '../../services/factura-cv-service';

const SIN_VECINOS: VecinosDocumento<DestinoVecino> = { anterior: null, siguiente: null, posicion: null, total: 0 };

export function useVecinosFacturas(tipo: TipoFactura, idActual: string, activo: boolean): VecinosDocumento<DestinoVecino> {
  const { state } = useLocation();
  const base = tipo === 'compra' ? '/compras' : '/ventas';
  const origen = state as { volverA?: string; facturas?: string[] } | null;
  if (!activo || origen?.volverA?.split('?')[0] !== base || !Array.isArray(origen.facturas)) return SIN_VECINOS;
  const vecinos = vecinosEnSecuencia(origen.facturas, id => id === idActual);
  const destino = (id: string | null) => id ? { to: `${base}/${id}`, state } : null;
  return { ...vecinos, anterior: destino(vecinos.anterior), siguiente: destino(vecinos.siguiente) };
}
