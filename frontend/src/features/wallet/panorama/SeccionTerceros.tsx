import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { RespuestaSaldos } from '@shared/types/saldos.js';
import { Bloque, SkeletonBloque } from '../../../components/ui';
import { MONTO_OCULTO, formatearMonto } from '../wallet-grupos';
import { Aviso, ErrorConReintento } from './BloquePanorama';
import { TOP_TERCEROS } from './panorama-config';
import { construirTerceros, tomarTop, type FilaTercero, type ListaTerceros, type MotivoTercero, type OrigenTercero } from './panorama-terceros';
import type { EstadoCarga } from './usePanoramaDatos';

const ETIQUETA_MOTIVO: Record<MotivoTercero, string> = {
  factura_pendiente: 'Facturas sin cobrar',
  saldo_a_favor: 'Adelanto o pago de más a proveedor',
  por_pagar: 'Facturas sin pagar',
  anticipo_cliente: 'Anticipo recibido de cliente',
};

const NOMBRE_ORIGEN: Record<OrigenTercero, string> = { cliente: 'clientes', proveedor: 'proveedores' };

function FilaTerceroVista({ fila, ocultar }: { fila: FilaTercero; ocultar: boolean }) {
  const detalle = [ETIQUETA_MOTIVO[fila.motivo], fila.antiguedadDias !== null ? `${fila.antiguedadDias} días` : null].filter(Boolean).join(' · ');
  return (
    <li>
      <Link
        to={fila.rutaEstadoCuenta}
        className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 hover:bg-w-grupo focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-w-texto">{fila.nombre}</span>
          <span className="block truncate text-xs text-w-texto2">{fila.origen === 'cliente' ? 'Cliente' : 'Proveedor'} · {detalle}</span>
        </span>
        <span className="shrink-0 text-sm font-semibold tabular-nums text-w-texto">{ocultar ? MONTO_OCULTO : formatearMonto(fila.montoUsd, 'USD')}</span>
      </Link>
    </li>
  );
}

interface ListaProps {
  titulo: string;
  vacio: string;
  lista: ListaTerceros;
  ocultar: boolean;
}

/** Lista ordenada con total y los N mayores; "Ver todos" despliega el resto. */
function ListaTercerosVista({ titulo, vacio, lista, ocultar }: ListaProps) {
  const [verTodos, setVerTodos] = useState(false);
  const { visibles, ocultas } = tomarTop(lista, verTodos ? lista.filas.length : TOP_TERCEROS);
  return (
    <section aria-label={titulo} className="rounded-2xl bg-w-tarjeta p-4">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-w-texto">{titulo}</h3>
        <span className="text-lg font-bold tabular-nums text-w-texto">{ocultar ? MONTO_OCULTO : formatearMonto(lista.totalUsd, 'USD')}</span>
      </div>
      {lista.filas.length === 0 ? <p className="text-sm text-w-texto2">{vacio}</p> : (
        <ul className="-mx-2">{visibles.map(f => <FilaTerceroVista key={`${f.origen}-${f.id}`} fila={f} ocultar={ocultar} />)}</ul>
      )}
      {(ocultas > 0 || (verTodos && lista.filas.length > TOP_TERCEROS)) && (
        <button type="button" onClick={() => setVerTodos(v => !v)} className="mt-2 text-sm font-medium text-w-acento underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento">
          {verTodos ? 'Ver menos' : `Ver todos (${lista.filas.length})`}
        </button>
      )}
    </section>
  );
}

interface Props {
  proveedores: EstadoCarga<RespuestaSaldos>;
  clientes: EstadoCarga<RespuestaSaldos>;
  ocultar: boolean;
}

function avisoFuente(origen: OrigenTercero, e: EstadoCarga<RespuestaSaldos>) {
  if (e.estado === 'sinPermiso') return <Aviso key={origen}>No incluye {NOMBRE_ORIGEN[origen]}: sin permiso para verlos.</Aviso>;
  if (e.estado === 'error') {
    return <ErrorConReintento key={origen} titulo={`No se pudieron cargar los ${NOMBRE_ORIGEN[origen]}`} mensaje={e.mensaje} onReintentar={e.recargar} />;
  }
  return null;
}

/** Por cobrar / por pagar: dos listas con los saldos de clientes y proveedores (misma cifra que cada estado de cuenta).
 *  Cada fuente falla o se niega por separado; la que falta se dice y sus terceros NO se suman. */
export default function SeccionTerceros({ proveedores, clientes, ocultar }: Props) {
  const carga = proveedores.estado === 'cargando' || clientes.estado === 'cargando';
  const terceros = construirTerceros({
    proveedores: proveedores.estado === 'listo' ? proveedores.dato : null,
    clientes: clientes.estado === 'listo' ? clientes.dato : null,
  });
  return (
    <Bloque
      titulo="Proveedores y clientes"
      queEstasViendo="Lo que nos deben y lo que debemos, según el estado de cuenta de cada cliente y proveedor. Un adelanto a un proveedor es dinero a nuestro favor y un anticipo de un cliente es dinero que le debemos."
    >
      <div className="space-y-3">
        {avisoFuente('proveedor', proveedores)}
        {avisoFuente('cliente', clientes)}
        {carga && <SkeletonBloque alto="h-32" etiqueta="Cargando proveedores y clientes" />}
        {!carga && terceros.fuentesFaltantes.length < 2 && (
          <div className="grid gap-3 md:grid-cols-2">
            <ListaTercerosVista titulo="Nos deben" vacio="Nadie nos debe nada por ahora." lista={terceros.nosDeben} ocultar={ocultar} />
            <ListaTercerosVista titulo="Debemos" vacio="No debemos nada por ahora." lista={terceros.debemos} ocultar={ocultar} />
          </div>
        )}
        {terceros.descartados > 0 && <Aviso>{terceros.descartados} saldos con un número no válido no se muestran ni se suman.</Aviso>}
      </div>
    </Bloque>
  );
}
