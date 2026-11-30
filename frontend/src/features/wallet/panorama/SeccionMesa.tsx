import type { Banca } from '@shared/types/index.js';
import type { CambistaConSaldo } from '@shared/types/mesa-cambio.js';
import { Link } from 'react-router-dom';
import { MONTO_OCULTO, formatearMonto } from '../wallet-grupos';
import BloquePanorama, { Aviso } from './BloquePanorama';
import { resumirMesa, type FilaCambista } from './panorama-mesa';
import type { EstadoCarga } from './usePanoramaDatos';

const Monto = ({ valor, ocultar }: { valor: number; ocultar: boolean }) => <>{ocultar ? MONTO_OCULTO : formatearMonto(valor, 'USD')}</>;

function Columna({ titulo, total, filas, vacio, ocultar }: { titulo: string; total: number; filas: readonly FilaCambista[]; vacio: string; ocultar: boolean }) {
  return (
    <section aria-label={titulo} className="rounded-2xl bg-w-tarjeta p-4">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-w-texto">{titulo}</h3>
        <span className="text-lg font-bold tabular-nums text-w-texto"><Monto valor={total} ocultar={ocultar} /></span>
      </div>
      {filas.length === 0 ? <p className="text-sm text-w-texto2">{vacio}</p> : (
        <ul className="divide-y divide-w-borde">
          {filas.map(f => (
            <li key={f.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="truncate text-w-texto">{f.nombre}</span>
              <span className="shrink-0 font-medium tabular-nums text-w-texto"><Monto valor={f.montoUsd} ocultar={ocultar} /></span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

interface Props {
  mesa: EstadoCarga<CambistaConSaldo[]>;
  /** Cuentas ya cargadas (solo para mostrar Caja Cambios si tiene saldo). */
  cuentas: readonly Banca[] | null;
  ocultar: boolean;
}

/** Mesa de cambio: saldo con cada cambista. El saldo YA incluye lo pendiente de cobro parcial: no se suma otra vez. */
export default function SeccionMesa({ mesa, cuentas, ocultar }: Props) {
  return (
    <BloquePanorama
      titulo="Mesa de cambio"
      queEstasViendo="Saldo en USD con cada cambista: lo que nos deben (incluye lo pendiente de cobro de transferencias parciales) y lo que les debemos."
      estado={mesa}
    >
      {lista => {
        const r = resumirMesa(lista, cuentas);
        return (
          <div className="space-y-3">
            <div className="grid gap-3 md:grid-cols-2">
              <Columna titulo="Cambistas nos deben" total={r.totalNosDebenUsd} filas={r.nosDeben} vacio="Ningún cambista nos debe por ahora." ocultar={ocultar} />
              <Columna titulo="Debemos a cambistas" total={r.totalDebemosUsd} filas={r.debemos} vacio="No debemos nada a cambistas." ocultar={ocultar} />
            </div>
            {r.cajaCambios && (
              <Aviso>
                {r.cajaCambios.nombre} tiene {ocultar ? MONTO_OCULTO : formatearMonto(r.cajaCambios.saldo, r.cajaCambios.moneda)}
                {r.cajaCambios.archivada ? ' (cuenta archivada)' : ''}. Ya está contada en cajas, no se suma aquí.{' '}
                <Link to="/wallet/cuentas" className="font-medium text-w-acento underline">Ver cuentas</Link>
              </Aviso>
            )}
          </div>
        );
      }}
    </BloquePanorama>
  );
}
