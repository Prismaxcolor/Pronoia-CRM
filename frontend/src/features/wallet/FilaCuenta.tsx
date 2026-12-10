import { Link } from 'react-router-dom';
import { Archive, ArchiveRestore, ChevronLeft, ChevronRight, ListOrdered, Pencil, Scale } from 'lucide-react';
import type { Banca } from '@shared/types/index.js';
import { Insignia } from '../../components/ui';
import BotonOjoSeleccion from './BotonOjoSeleccion';
import IconoTipoCuenta from './IconoTipoCuenta';
import { colorSegunSeleccion } from './inicio-estado-cuenta';
import type { GestionCuentas } from './useGestionCuentas';
import { colorCuenta, rutaDetalleCuenta, rutaRegistros } from './wallet-cuentas-logica';
import { MONTO_OCULTO, formatearMonto, grupoDeBanca } from './wallet-grupos';
import type { EstadoCuentaSeleccion } from './wallet-prefs';
import { avisoDeUmbral, etiquetaTipoWallet } from './wallet-tipos-cuenta';

const BOTON = 'rounded-full p-2 text-w-texto2 hover:bg-w-grupo focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento disabled:cursor-not-allowed disabled:opacity-40';

export interface OrdenFila {
  onAntes?: () => void;
  onDespues?: () => void;
}

interface Props {
  banca: Banca;
  /** Enmascarar el monto (preferencia global "Ocultar cantidades"). */
  enmascarar: boolean;
  /** Cómo está frente a la selección global: sin selección, elegida (en color) o fuera de ella (en gris). */
  estado: EstadoCuentaSeleccion;
  modoMultiple: boolean;
  onTocarOjo: () => void;
  onMantenerOjo: () => void;
  gestion: GestionCuentas;
  /** Solo con el modo "Ordenar" activo. */
  orden?: OrdenFila;
}

function BotonesOrden({ nombre, orden }: { nombre: string; orden: OrdenFila }) {
  return (
    <>
      <button type="button" onClick={orden.onAntes} disabled={!orden.onAntes} className={BOTON} title="Mover antes" aria-label={`Mover la cuenta ${nombre} antes`}>
        <ChevronLeft size={18} aria-hidden="true" />
      </button>
      <button type="button" onClick={orden.onDespues} disabled={!orden.onDespues} className={BOTON} title="Mover después" aria-label={`Mover la cuenta ${nombre} después`}>
        <ChevronRight size={18} aria-hidden="true" />
      </button>
    </>
  );
}

function BotonesGestion({ banca, gestion }: { banca: Banca; gestion: GestionCuentas }) {
  const { nombre } = banca;
  return (
    <>
      <Link to={rutaRegistros([banca.id])} className={BOTON} title="Ver los registros de esta cuenta" aria-label={`Ver los registros de la cuenta ${nombre}`}>
        <ListOrdered size={18} aria-hidden="true" />
      </Link>
      {gestion.puedeEditarCuenta(banca) && !banca.archivada && (
        <button type="button" onClick={() => gestion.abrirEditar(banca)} className={BOTON} title="Editar cuenta" aria-label={`Editar la cuenta ${nombre}`}>
          <Pencil size={18} aria-hidden="true" />
        </button>
      )}
      {gestion.puedeAjustarCuenta(banca) && (
        <button type="button" onClick={() => gestion.abrirAjuste(banca)} className={BOTON} title="Ajustar saldo" aria-label={`Ajustar el saldo de la cuenta ${nombre}`}>
          <Scale size={18} aria-hidden="true" />
        </button>
      )}
      {gestion.puedeArchivarCuenta(banca) && !banca.archivada && (
        <button type="button" onClick={() => void gestion.archivar(banca)} className={BOTON} title="Archivar cuenta" aria-label={`Archivar la cuenta ${nombre}`}>
          <Archive size={18} aria-hidden="true" />
        </button>
      )}
      {gestion.puedeArchivarCuenta(banca) && banca.archivada && (
        <button type="button" onClick={() => void gestion.restaurar(banca)} className={BOTON} title="Restaurar cuenta" aria-label={`Restaurar la cuenta ${nombre}`}>
          <ArchiveRestore size={18} aria-hidden="true" />
        </button>
      )}
    </>
  );
}

/** Fila de una cuenta: tocarla abre su detalle; a la derecha, el ojo (selector global de cuentas), el orden y las acciones de gestión. */
function FilaCuenta({ banca, enmascarar, estado, modoMultiple, onTocarOjo, onMantenerOjo, gestion, orden }: Props) {
  const grupo = grupoDeBanca(banca);
  const color = colorSegunSeleccion(colorCuenta(banca, grupo), estado);
  const aviso = avisoDeUmbral(banca);
  return (
    <li className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 ${banca.archivada ? 'opacity-70' : ''}`}>
      <Link
        to={rutaDetalleCuenta(banca.id)}
        className="flex min-w-0 flex-1 basis-48 items-center gap-4 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento"
        title="Ver el detalle de esta cuenta"
      >
        <IconoTipoCuenta tipoWallet={banca.tipoWallet} grupo={grupo} imagenUrl={estado === 'gris' ? null : banca.imagenUrl} colorPropio={color} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="break-words text-base text-w-texto">{banca.nombre}</span>
            {banca.tipoWallet && <span className="text-xs text-w-texto2">{etiquetaTipoWallet(banca.tipoWallet)}</span>}
            {banca.archivada && <Insignia forma="cuadrada" icono={<Archive size={10} />}>Archivada</Insignia>}
            {banca.puedeEditar === false && <Insignia forma="cuadrada">Solo consulta</Insignia>}
            {aviso && !enmascarar && <Insignia forma="cuadrada" tono={aviso.tipo === 'bajo' ? 'peligro' : 'aviso'}>{aviso.texto}</Insignia>}
          </span>
          <span className={`block truncate text-2xl font-bold tabular-nums ${banca.saldo < 0 && !enmascarar ? 'text-w-negativo' : ''}`}>
            {enmascarar ? MONTO_OCULTO : formatearMonto(banca.saldo, banca.moneda)}
            {banca.saldo < 0 && !enmascarar && <span className="sr-only"> (saldo negativo)</span>}
          </span>
        </span>
      </Link>
      <span className="ml-auto flex items-center">
        {orden && <BotonesOrden nombre={banca.nombre} orden={orden} />}
        <BotonOjoSeleccion
          nombre={banca.nombre}
          estado={estado}
          modoMultiple={modoMultiple}
          onTocar={onTocarOjo}
          onMantener={onMantenerOjo}
          tamano={18}
          className="p-2"
        />
        <BotonesGestion banca={banca} gestion={gestion} />
      </span>
    </li>
  );
}

export default FilaCuenta;
