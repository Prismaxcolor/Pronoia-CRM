import { useLocation } from 'react-router-dom';
import { vecinosEnSecuencia, type DestinoVecino, type VecinosDocumento } from '../../lib/navegacion-documentos';

export function useVecinosTicket(idActual: string): VecinosDocumento<DestinoVecino> {
  const { state } = useLocation();
  const origen = state as { tickets?: string[] } | null;
  const vecinos = vecinosEnSecuencia(origen?.tickets ?? [], id => id === idActual);
  const destino = (id: string | null) => id ? { to: `/pesaje/${id}`, state } : null;
  return { ...vecinos, anterior: destino(vecinos.anterior), siguiente: destino(vecinos.siguiente) };
}
