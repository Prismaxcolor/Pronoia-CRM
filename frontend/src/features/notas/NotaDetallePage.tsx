import MarcaDocumento from '../../components/MarcaDocumento';
import { useEffect, useState } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { Printer, FileDown, Tag } from 'lucide-react';
import { BotonAccion, EncabezadoPagina, EstadoVacio, SkeletonBloque } from '../../components/ui';
import { obtenerNotaAjuste, type NotaAjusteDetalle } from '../../services/nota-ajuste-service';
import { obtenerNotaAjusteCliente, type NotaAjusteClienteDetalle } from '../../services/nota-ajuste-cliente-service';
import type { TipoEntidad } from '../../services/estado-cuenta-service';
import { descargarNotaPDF } from '../../services/nota-export';
import FilaDocumento from '../../components/FilaDocumento';
import CompartirBoton from '../../components/CompartirBoton';
import { formatearFecha } from '../../lib/formato';
import { useAuth } from '../../hooks/use-auth-context';
import EtiquetaCategoria from '../cochinito/categorias/EtiquetaCategoria';
import CambiarCategoriaNotaModal from '../estado-cuenta/CambiarCategoriaNotaModal';
import { formatearFechaHora, nombreYMomento } from '../../lib/fecha-negocio';
import { LECTURAS } from '../../lib/offline/prefijos-lectura';
import NavegacionDocumentos from '../../components/NavegacionDocumentos';
import { useVecinosEstadoCuenta } from '../estado-cuenta/useVecinosEstadoCuenta';

interface Props {
  tipoEntidad: TipoEntidad;
}

// Mismos colores que EstadoCuentaPage.tsx (BADGE_POR_TIPO) — no inventar otros.
const BADGE_POR_TIPO: Record<'credito' | 'debito', string> = {
  credito: 'bg-blue-100 text-blue-700',
  debito: 'bg-purple-100 text-purple-700',
};

const TITULO_POR_TIPO: Record<'credito' | 'debito', string> = {
  credito: 'Nota de crédito',
  debito: 'Nota de débito',
};

function fmt(n: number): string {
  return n.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Detalle imprimible de una nota, compartido entre proveedor y cliente
 *  (Bloque 45) — misma pantalla, solo cambia de qué servicio/ruta se lee. */
function NotaDetallePage({ tipoEntidad }: Props) {
  const esProveedor = tipoEntidad === 'proveedor';
  const { entidadId = '', notaId = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { tienePermiso } = useAuth();
  const [cambiandoCategoria, setCambiandoCategoria] = useState(false);
  // Al guardar la categoría se vuelve a leer la nota: el contador forma parte de la clave.
  const [recarga, setRecarga] = useState(0);

  // Mismo patrón que FacturaDetallePage: si se llegó desde Estado de Cuenta,
  // "volver" regresa ahí directo en vez del listado de proveedores/clientes.
  const navState = location.state as { volverA?: string; volverALabel?: string } | null;
  const ruta = navState?.volverA ?? `/${esProveedor ? 'proveedores' : 'clientes'}/${entidadId}/estado-cuenta`;
  const etiquetaVolver = navState?.volverALabel ?? 'Estado de cuenta';
  const vecinos = useVecinosEstadoCuenta(tipoEntidad, entidadId, notaId);

  // El resultado guarda la clave con la que se pidió: mientras no coincida con
  // la clave actual se muestra el spinner (sin setState síncrono en el efecto).
  const clave = `${esProveedor}|${entidadId}|${notaId}|${recarga}`;
  const [resultado, setResultado] = useState<{ clave: string; nota: NotaAjusteDetalle | NotaAjusteClienteDetalle | null } | null>(null);
  const cargando = resultado?.clave !== clave;
  const nota = resultado?.clave === clave ? resultado.nota : null;

  useEffect(() => {
    let vigente = true;
    const promesa = esProveedor ? obtenerNotaAjuste(entidadId, notaId) : obtenerNotaAjusteCliente(entidadId, notaId);
    promesa
      .catch(() => null)
      .then(n => { if (vigente) setResultado({ clave, nota: n }); });
    return () => { vigente = false; };
  }, [esProveedor, entidadId, notaId, clave]);

  if (cargando) {
    return (
      <div className="max-w-2xl" aria-busy="true">
        <SkeletonBloque alto="h-16" conMargen etiqueta="Cargando encabezado" />
        <SkeletonBloque alto="h-72" etiqueta="Cargando nota" />
      </div>
    );
  }

  if (!nota) {
    return (
      <div className="max-w-xl">
        <EstadoVacio
          mensaje="No se encontró la nota"
          descripcion="Puede que se haya eliminado o que el enlace sea incorrecto."
          accion={{ etiqueta: `Volver a ${etiquetaVolver}`, to: ruta }}
        />
      </div>
    );
  }

  const puedeEditar = tienePermiso(esProveedor ? 'proveedores' : 'clientes', 'editar');
  const titulo = TITULO_POR_TIPO[nota.tipo];
  const nombreEntidad = 'nombreProveedor' in nota ? nota.nombreProveedor : nota.nombreCliente;
  const leyendaSaldo = nota.tipo === 'credito'
    ? `Resta del saldo que ${esProveedor ? 'le debemos al proveedor' : 'nos debe el cliente'}.`
    : `Suma al saldo que ${esProveedor ? 'le debemos al proveedor' : 'nos debe el cliente'}.`;

  return (
    <div className="max-w-2xl print-documento print:max-w-none">
      {/* Encabezado de marca — solo el logo, estándar en todo documento impreso. */}
      <div className="hidden print:flex items-center justify-end mb-6">
        <MarcaDocumento />
      </div>

      <NavegacionDocumentos nombre="documento" {...vecinos} />

      {/* Cabecera del estándar. Las migas son navegación: no se imprimen. */}
      <div className="print:[&_nav]:hidden">
        <EncabezadoPagina lecturas={LECTURAS.estadoCuenta}
          migas={[{ etiqueta: etiquetaVolver, to: ruta }, { etiqueta: titulo }]}
          titulo={titulo}
          subtitulo={`Ref. ${nota.codigo ?? `N.º ${nota.id.slice(0, 8)}`} · ${formatearFecha(nota.fecha)}`}
          acciones={(
            <div className="print:hidden flex flex-wrap items-center gap-2">
              <BotonAccion variante="secundario" onClick={() => descargarNotaPDF(nota, esProveedor)} icono={<FileDown size={16} />}>PDF</BotonAccion>
              <BotonAccion variante="secundario" onClick={() => window.print()} icono={<Printer size={16} />}>Imprimir</BotonAccion>
              <CompartirBoton titulo={`Nota ${nota.codigo ?? nota.id.slice(0, 8)} ${nombreEntidad}`} />
            </div>
          )}
        />
      </div>

      <div className="-mt-3 mb-6 flex flex-wrap items-center gap-2">
        <span className={`px-2 py-0.5 rounded-full text-xs ${BADGE_POR_TIPO[nota.tipo]} print:border print:border-black print:bg-transparent`}>
          {titulo}
        </span>
        {nota.anulada && (
          <span className="px-2 py-0.5 rounded-full text-xs bg-slate-100 text-slate-700 print:border print:border-black print:bg-transparent">
            Anulada
          </span>
        )}
        {nota.pagada && !nota.anulada && (
          <span className="px-2 py-0.5 rounded-full text-xs bg-emerald-100 text-emerald-800 print:border print:border-black print:bg-transparent">
            {esProveedor ? 'Pagada' : 'Cobrada'}
          </span>
        )}
      </div>

      {/* Documento puramente monetario: sin tarjeta redondeada, solo filas
       *  con divisor — el mismo patrón de encabezado de todo el sistema. */}
      <div className="mb-6">
        <FilaDocumento label={esProveedor ? 'Proveedor' : 'Cliente'} valor={nombreEntidad} />
        <FilaDocumento label="Fecha" valor={formatearFecha(nota.fecha)} />
        <FilaDocumento label="Correlativo" valor={nota.codigo ?? '—'} />
        {nota.facturaAsociada && (
          <FilaDocumento
            label="Factura asociada"
            valor={nota.facturaAsociada.codigo ?? `N.º ${nota.facturaAsociada.id.slice(0, 8)}`}
            onClick={() => navigate(`${esProveedor ? '/compras' : '/ventas'}/${nota.facturaAsociada!.id}`, {
              state: navState ?? { volverA: ruta, volverALabel: etiquetaVolver },
            })}
          />
        )}
        <FilaDocumento label="Motivo" valor={nota.motivo} />
        {(nota.categoria || puedeEditar) && (
          <div className="flex items-center justify-between gap-3 py-2.5 border-b border-border print:border-black">
            <span className="text-text-secondary text-sm">Categoría</span>
            <span className="flex flex-wrap items-center justify-end gap-2">
              {nota.categoria
                ? <EtiquetaCategoria nombre={nota.categoria.nombre} color={nota.categoria.color} imagenUrl={nota.categoria.imagenUrl} />
                : <span className="text-text-muted text-sm print:hidden">Sin categoría</span>}
              {puedeEditar && !nota.anulada && (
                <button type="button" onClick={() => setCambiandoCategoria(true)} className="print:hidden inline-flex items-center gap-1 rounded text-xs font-medium text-brand-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
                  <Tag size={12} aria-hidden="true" />{nota.categoria ? 'Cambiar' : 'Asignar'}
                </button>
              )}
            </span>
          </div>
        )}
        <FilaDocumento label="Registrado por" valor={nombreYMomento(nota.registradoPor, nota.registradoEn)} />
        {nota.anulada && (
          <>
            <FilaDocumento label="Anulada el" valor={nota.anuladaAt ? formatearFechaHora(nota.anuladaAt) : '—'} />
            <FilaDocumento label="Anulada por" valor={nota.anuladaPor ?? '—'} />
            <FilaDocumento label="Motivo de anulación" valor={nota.anuladaMotivo ?? '—'} />
          </>
        )}

        <div className="flex justify-between items-baseline mt-4 pt-3 border-t-2 border-brand-700 print:border-black">
          <span className="font-semibold text-text-primary text-lg">Monto</span>
          <span className={`text-2xl font-bold text-brand-700 ${nota.anulada ? 'line-through' : ''}`}>
            {fmt(nota.monto)}
          </span>
        </div>

        <p className="text-xs text-text-muted mt-3">{leyendaSaldo}</p>
      </div>

      {cambiandoCategoria && (
        <CambiarCategoriaNotaModal
          esProveedor={esProveedor}
          entidadId={entidadId}
          notaId={nota.id}
          categoriaActualId={nota.categoria?.id ?? null}
          onClose={() => setCambiandoCategoria(false)}
          onGuardado={() => { setCambiandoCategoria(false); setRecarga(n => n + 1); }}
        />
      )}
    </div>
  );
}

export default NotaDetallePage;
