import { nombreOperacion } from '../../lib/operacion-galpon';
import { Link } from 'react-router-dom';
import { FileText, HandCoins } from 'lucide-react';
import { Insignia } from '../../components/ui';
import { MONTO_OCULTO, formatearMonto } from './wallet-grupos';
import type { CuentaTercero } from './wallet-terceros-cuentas';

const COLOR_TERCERO = '#D32F2F';

interface Props {
  tercero: CuentaTercero;
  enmascarar: boolean;
}

/**
 * Fila de un tercero (proveedor o cliente) dentro del grupo "Otro" (D-01): SOLO LECTURA. Muestra su saldo del estado de
 * cuenta, del lado de Pronoia, y enlaza a ese estado de cuenta. No tiene ojo, edición, ajuste ni archivado: no es una cuenta real.
 */
function FilaCuentaTercero({ tercero, enmascarar }: Props) {
  const negativo = tercero.saldoUsd < 0 && !enmascarar;
  return (
    <li className="px-4 py-3">
      <Link
        to={tercero.ruta}
        className="flex min-w-0 items-center gap-4 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento"
        title="Ver el estado de cuenta"
      >
        <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl text-white" style={{ backgroundColor: COLOR_TERCERO }}>
          <HandCoins size={28} strokeWidth={2} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="break-words text-base text-w-texto">{tercero.nombre}</span>
            <Insignia forma="cuadrada" icono={<FileText size={10} />}>{tercero.origen === 'cliente' ? 'Cliente' : 'Proveedor'} · solo lectura</Insignia>
          </span>
          <span className={`block truncate text-2xl font-bold tabular-nums ${negativo ? 'text-w-negativo' : ''}`}>
            {enmascarar ? MONTO_OCULTO : formatearMonto(tercero.saldoUsd, 'USD')}
            {negativo && <span className="sr-only"> (saldo negativo: {nombreOperacion} debe este monto)</span>}
          </span>
        </span>
      </Link>
    </li>
  );
}

export default FilaCuentaTercero;
