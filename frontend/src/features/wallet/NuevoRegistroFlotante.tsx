import { useState } from 'react';
import type { Banca } from '@shared/types/index.js';
import { useAuth } from '../../hooks/use-auth-context';
import BotonFlotanteNuevo, { type TipoDesdeBoton } from '../cochinito/formulario/BotonFlotanteNuevo';
import CrearMovimientoModal from '../cochinito/CrearMovimientoModal';
import type { EstadoTasasUsd } from '../cochinito/equivalente-usd';

interface Props {
  /** Cuentas donde se puede registrar (sin archivadas). */
  bancas: Banca[];
  tasasUsd: EstadoTasasUsd;
  /** La única cuenta seleccionada (D-17: nunca la primera de la lista); undefined si hay 0 o varias. */
  bancaInicialId?: string;
  /** El movimiento ya se guardó (el modal mostró su aviso): recarga lo que corresponda. */
  onCreado: () => void;
}

/**
 * Botón flotante "+" (INI-16, REG-59) con su modal: "Transferencia" y "Nuevo registro" abren `CrearMovimientoModal` con la
 * pestaña pedida. Sin permiso de crear no se muestra. Quien lo monta pone `<EspacioParaBotonFlotante />` al final de su lista.
 */
function NuevoRegistroFlotante({ bancas, tasasUsd, bancaInicialId, onCreado }: Props) {
  const { tienePermiso } = useAuth();
  const [tipo, setTipo] = useState<TipoDesdeBoton | null>(null);
  if (!tienePermiso('cochinito', 'crear')) return null;
  return (
    <>
      <BotonFlotanteNuevo onElegir={setTipo} />
      {tipo && (
        <CrearMovimientoModal
          bancas={bancas}
          tasasUsd={tasasUsd}
          tipoInicial={tipo}
          bancaInicialId={bancaInicialId}
          onClose={() => setTipo(null)}
          onCreado={() => { setTipo(null); onCreado(); }}
        />
      )}
    </>
  );
}

export default NuevoRegistroFlotante;
