import ImagenDeOperacion from '../../components/ImagenDeOperacion';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { Ban, CheckCircle2, ChevronLeft, ChevronRight, EyeOff, FileDown, Pencil } from 'lucide-react';
import { BotonAccion, EncabezadoPagina, EstadoVacio, Insignia, SkeletonBloque, formatearNumero } from '../../components/ui';
import FilaDocumento from '../../components/FilaDocumento';
import CompartirBoton from '../../components/CompartirBoton';
import HistorialEdiciones from '../../components/HistorialEdiciones';
import LeyendaRegistro from '../../components/LeyendaRegistro';
import VisorFotos from '../../components/VisorFotos';
import AnularConLlaveModal from '../../components/AnularConLlaveModal';
import { useAuth } from '../../hooks/use-auth-context';
import { useToast } from '../../hooks/use-toast-context';
import CobrarTransferenciaModal from './CobrarTransferenciaModal';
import { montoCobradoMesa, montoPendienteMesa } from './cobro-mesa';
import { obtenerBancas, obtenerDetalleMovimiento, type DetalleMovimiento } from '../../services/banca-service';
import { esGalpon } from '../../lib/operacion-galpon';
import { anularEnvioAlcoven, anularMovimiento } from '../../services/transaccion-edicion-service';
import { formatearFecha } from '../../lib/formato';
import { formatearFechaHora } from '../../lib/fecha-negocio';
import { montoUsdDe } from '../../lib/cochinito-kpis';
import type { Banca } from '@shared/types/index.js';
import EditarMovimientoModal from './EditarMovimientoModal';
import { descargarMovimientoPDF } from './movimiento-pdf';
import {
  ETIQUETA_SUBTIPO_MOVIMIENTO, ETIQUETA_TIPO_MOVIMIENTO, esCargoDeComision, esComisionDeMesa, esManualVigente, tieneComision, esTransferenciaEnProceso, etiquetaEstadoMesa, etiquetaOperacion,
  idsDeNavegacion, montoQueRecibeElDestino, montosTransferencia, numeroMovimiento, rutaDetalleMovimiento, vecinosEnLista, textoComisionMesa,
  recursoComprobanteOperacion, rutaComprobanteOperacion, tasaDe, tituloCompartirMovimiento,
} from './detalle-movimiento';
import { LECTURAS } from '../../lib/offline/prefijos-lectura';
import { useCategorias } from './categorias/useCategorias';
import { etiquetaCategoria } from './categorias/categorias-logica';
import { destinoVolver } from './origen-detalle';
import { MONTO_OCULTO } from '../wallet/wallet-grupos';
import { movimientoConMontoOculto, textoLibreSegunPrivacidad } from '../wallet/registros/registros-privacidad';
import { useWalletPrefsOpcional } from '../wallet/wallet-prefs';

const simbolo = (moneda: string) => (moneda === 'USD' ? 'USD' : moneda === 'VES' ? 'Bs' : moneda);
const fmtMonto = (n: number, moneda: string) => `${simbolo(moneda)} ${formatearNumero(n, 2)}`;

/** Privacidad de la Wallet nueva aplicada a esta pantalla: `mk` enmascara un monto; `tx` los importes escritos en un texto libre.
 *  Sin nada oculto (o abierta desde la Wallet clásica sin preferencias) devuelven el texto tal cual. */
interface Vista { mk: (texto: string) => string; tx: (texto: string) => string }

function crearVista(ocultar: boolean): Vista {
  return { mk: t => (ocultar ? MONTO_OCULTO : t), tx: t => textoLibreSegunPrivacidad(t, ocultar) };
}

interface Resultado { id: string; version: number; detalle: DetalleMovimiento | null; bancas: Banca[] }

function Galeria({ fotos, onAbrir }: { fotos: string[]; onAbrir: (i: number) => void }) {
  return (
    <div className="mt-4 border-t border-border pt-3 print:border-black">
      <p className="mb-2 text-xs font-medium text-text-secondary">{fotos.length === 1 ? 'Comprobante adjunto' : 'Comprobantes adjuntos'}</p>
      <div className="flex flex-wrap gap-3">
        {fotos.map((url, i) => (
          <a key={url} href={url} target="_blank" rel="noreferrer" onClick={e => { e.preventDefault(); onAbrir(i); }} aria-label={`Ampliar comprobante ${i + 1}`}>
            <ImagenDeOperacion decoding="async" src={url} alt={`Comprobante ${i + 1}`} crossOrigin="anonymous" className="max-h-44 max-w-full rounded-lg border border-border object-contain" />
          </a>
        ))}
      </div>
    </div>
  );
}

function BannerAnulado({ detalle }: { detalle: DetalleMovimiento }) {
  const { anuladoMotivo, anuladoEn } = detalle.movimiento;
  return (
    <div role="alert" className="mb-4 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 print:border-black print:bg-transparent print:text-black">
      <p className="font-bold uppercase tracking-wide">Anulado</p>
      <p>
        {anuladoMotivo ? `Motivo: ${anuladoMotivo}. ` : ''}
        {detalle.anuladoPorNombre ? `Por ${detalle.anuladoPorNombre}` : ''}{anuladoEn ? ` el ${formatearFechaHora(anuladoEn)}` : ''}.
        {' '}Ya no cuenta en los saldos ni en los indicadores.
      </p>
    </div>
  );
}

/** Filas etiqueta/valor del documento (las vacías no se muestran). */
function FilasMesa({ detalle, simboloDestino, vista }: { detalle: DetalleMovimiento; simboloDestino: string; vista: Vista }) {
  const { mk } = vista;
  const m = detalle.movimiento;
  const recibe = montoQueRecibeElDestino(m);
  const enProceso = esTransferenciaEnProceso(m);
  return (
    <>
      <FilaDocumento label="Mesa de cambio" valor={detalle.cambistaNombre ?? 'Cambista (sin permiso para ver el nombre)'} />
      <FilaDocumento label="Estado de la transferencia" valor={m.anulado ? 'Anulada' : (etiquetaEstadoMesa(m) ?? '—')} />
      {m.mesaMontoBruto != null && <FilaDocumento label="Entrega el cambista" valor={mk(`${simboloDestino} ${formatearNumero(m.mesaMontoBruto, 2)}`)} />}
      <FilaDocumento label="Comisión del cambio" valor={mk(textoComisionMesa(m, simboloDestino))} />
      {recibe != null && <FilaDocumento label={enProceso ? 'Recibirá la banca destino al completar' : 'Recibe la banca destino'} valor={mk(`${simboloDestino} ${formatearNumero(recibe, 2)}`)} />}
      {m.mesaEstado === 'parcial' && montoCobradoMesa(m) != null && <FilaDocumento label="Ya cobrado" valor={mk(`${simboloDestino} ${formatearNumero(montoCobradoMesa(m) ?? 0, 2)}`)} />}
      {enProceso && montoPendienteMesa(m) != null && <FilaDocumento label="Pendiente por cobrar (el cambista nos debe)" valor={mk(`${simboloDestino} ${formatearNumero(montoPendienteMesa(m) ?? 0, 2)}`)} />}
      {m.mesaCompletadaEn && <FilaDocumento label="Completada" valor={formatearFechaHora(m.mesaCompletadaEn)} />}
      {m.mesaObservacion && <FilaDocumento label="Observación" valor={vista.tx(m.mesaObservacion)} />}
    </>
  );
}

function Filas({ detalle, simboloDestino, categoria, equivalenteAparte, vista }: { detalle: DetalleMovimiento; simboloDestino: string; categoria: string | null; equivalenteAparte: boolean; vista: Vista }) {
  const { mk, tx } = vista;
  const m = detalle.movimiento;
  const tasa = tasaDe(m);
  const usd = montoUsdDe(m);
  const tercero = detalle.proveedorNombre ?? detalle.clienteNombre;
  const rolTercero = m.proveedorId ? 'Proveedor' : 'Cliente';
  return (
    <>
      <FilaDocumento label="N°" valor={numeroMovimiento(m)} />
      <FilaDocumento label="Tipo" valor={m.subtipo ? `${ETIQUETA_TIPO_MOVIMIENTO[m.tipo]} · ${ETIQUETA_SUBTIPO_MOVIMIENTO[m.subtipo]}` : ETIQUETA_TIPO_MOVIMIENTO[m.tipo]} />
      <FilaDocumento label="Fecha" valor={formatearFecha(m.fecha)} />
      <FilaDocumento label={m.bancaDestinoId ? 'Banca origen' : 'Banca'} valor={detalle.bancaOrigenNombre ?? 'Banca desconocida'} />
      {m.bancaDestinoId && <FilaDocumento label="Banca destino" valor={detalle.bancaDestinoNombre ?? 'Banca desconocida'} />}
      {(m.proveedorId || m.clienteId) && <FilaDocumento label={rolTercero} valor={tercero ?? `${rolTercero} (sin permiso para ver el nombre)`} />}
      {categoria && <FilaDocumento label="Categoría" valor={categoria} />}
      {m.descripcion && <FilaDocumento label="Descripción" valor={tx(m.descripcion)} />}
      {m.referencia && <FilaDocumento label="Referencia" valor={tx(m.referencia)} />}
      {tasa != null && <FilaDocumento label="Tasa" valor={`${formatearNumero(tasa, 2)} Bs por USD`} />}
      {usd != null && m.moneda !== 'USD' && !equivalenteAparte && <FilaDocumento label="Equivalente en USD" valor={mk(`USD ${formatearNumero(usd, 2)}`)} />}
      {tieneComision(m) && <FilaDocumento label="Comisión bancaria" valor={`${mk(`Bs ${formatearNumero(m.comisionBancaria as number, 2)}`)} (cargada a la misma cuenta como un egreso aparte)`} />}
      {esCargoDeComision(m) && <FilaDocumento label={esComisionDeMesa(m) ? 'Comisión de la mesa de cambio de' : 'Comisión bancaria de'} valor={esComisionDeMesa(m) ? 'Una transferencia con mesa de cambio: se anula junto con ella' : 'Otro movimiento de Wallet: se anula junto con él'} />}
      {m.mesaCambistaId != null
        ? <FilasMesa detalle={detalle} simboloDestino={simboloDestino} vista={vista} />
        : m.montoDestino != null && <FilaDocumento label="Recibe la banca destino" valor={mk(formatearNumero(m.montoDestino, 2))} />}
    </>
  );
}

const ENLACE_VECINO = 'inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-text-primary hover:bg-surface-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400';
const ENLACE_VECINO_INACTIVO = 'inline-flex cursor-not-allowed items-center gap-1 rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-text-muted opacity-50';

/** Ir al movimiento anterior o siguiente (en el tiempo) de la lista que se estaba viendo, sin volver atrás. */
function NavegacionMovimientos({ ids, id, origen }: { ids: string[]; id: string; origen: string | null }) {
  const { anteriorId, siguienteId, posicion, total } = vecinosEnLista(ids, id);
  if (posicion === null) return null;
  // El origen (p. ej. Registros con sus filtros) viaja con la navegación para poder volver al mismo lugar.
  const estado = origen ? { navegacion: ids, origen } : { navegacion: ids };
  return (
    <nav aria-label="Navegar entre movimientos" className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
      {anteriorId
        ? <Link to={rutaDetalleMovimiento(anteriorId)} replace state={estado} className={ENLACE_VECINO} title="Ir al movimiento anterior (el inmediatamente más antiguo de la lista)"><ChevronLeft size={16} aria-hidden="true" /> Anterior</Link>
        : <span className={ENLACE_VECINO_INACTIVO} aria-disabled="true"><ChevronLeft size={16} aria-hidden="true" /> Anterior</span>}
      <span className="text-xs text-text-secondary">Movimiento {posicion} de {total}</span>
      {siguienteId
        ? <Link to={rutaDetalleMovimiento(siguienteId)} replace state={estado} className={ENLACE_VECINO} title="Ir al movimiento siguiente (el inmediatamente más reciente de la lista)">Siguiente <ChevronRight size={16} aria-hidden="true" /></Link>
        : <span className={ENLACE_VECINO_INACTIVO} aria-disabled="true">Siguiente <ChevronRight size={16} aria-hidden="true" /></span>}
    </nav>
  );
}

/** Detalle de un movimiento de Wallet: consultar, compartir como imagen, descargar PDF, editar o anular. */
function MovimientoDetallePage() {
  const { id = '' } = useParams();
  const { tienePermiso, usuario } = useAuth();
  const toast = useToast();
  // Privacidad de la Wallet nueva (no lanza fuera de ella: en la clásica no hay nada oculto y todo se ve como siempre).
  const prefs = useWalletPrefsOpcional();
  const [version, setVersion] = useState(0);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [modal, setModal] = useState<'editar' | 'anular' | 'cobrar' | null>(null);
  const [fotoAbierta, setFotoAbierta] = useState<number | null>(null);
  const categorias = useCategorias();
  // La secuencia pertenece a la lista de origen, con sus cuentas y filtros.
  const estadoRuta = useLocation().state;
  const idsEstado = idsDeNavegacion(estadoRuta);
  // A dónde vuelve: la lista de origen (Registros con sus filtros) o, sin ella, la Wallet clásica.
  const volver = destinoVolver(estadoRuta);
  const origenExplicito = (estadoRuta as { origen?: unknown } | null)?.origen ? volver.ruta : null;
  const idsNavegacion = idsEstado ?? [];

  useEffect(() => {
    let vigente = true;
    Promise.all([obtenerDetalleMovimiento(id), obtenerBancas({ incluirArchivadas: true })])
      .then(([detalle, bancas]) => { if (vigente) setResultado({ id, version, detalle, bancas }); });
    return () => { vigente = false; };
  }, [id, version]);

  const recargar = useCallback(() => { setModal(null); setVersion(v => v + 1); }, []);

  // Mientras no coincidan id y versión se muestra el esqueleto (sin setState síncrono en el efecto).
  if (resultado?.id !== id || resultado.version !== version) {
    return (
      <div className="max-w-2xl" aria-busy="true">
        <SkeletonBloque alto="h-16" conMargen etiqueta="Cargando encabezado" />
        <SkeletonBloque alto="h-72" etiqueta="Cargando movimiento" />
      </div>
    );
  }

  const { detalle, bancas } = resultado;
  if (!detalle) {
    return (
      <div className="max-w-xl">
        <EstadoVacio mensaje="No se encontró el movimiento" descripcion="Puede que el enlace sea incorrecto o que no tengas permiso para verlo." accion={{ etiqueta: volver.etiqueta === 'Registros' ? 'Volver a Registros' : 'Volver a Wallet', to: volver.ruta }} />
      </div>
    );
  }

  const m = detalle.movimiento;
  const ocultar = movimientoConMontoOculto(prefs);
  const vista = crearVista(ocultar);
  const { mk, tx } = vista;
  const nombreCategoria = etiquetaCategoria(m.categoriaId, categorias.indice)?.nombre ?? null;
  const numero = numeroMovimiento(m);
  const terceroOBanca = detalle.proveedorNombre ?? detalle.clienteNombre ?? detalle.bancaOrigenNombre;
  const rutaOperacion = rutaComprobanteOperacion(m);
  const puedeAbrirOperacion = rutaOperacion != null && tienePermiso(recursoComprobanteOperacion(m), 'ver');
  const manual = esManualVigente(m) && !esCargoDeComision(m);
  const puedeAnularEnvio = !esGalpon && usuario?.rol === 'superadmin' && !m.anulado
    && m.tipo === 'egreso' && m.grupoId === m.id && m.referencia === `ENVIO-ALCOVEN:${m.id}`;
  const tituloAnular = puedeAnularEnvio ? 'Anular envío' : 'Anular movimiento';
  const enProceso = esTransferenciaEnProceso(m);
  const puedeCompletar = enProceso && tienePermiso('cochinito', 'editar') && tienePermiso('mesa_cambio', 'ver');
  const monedaDestino = bancas.find(b => b.id === m.bancaDestinoId)?.moneda ?? m.moneda;
  const simboloDestino = simbolo(monedaDestino);
  // Transferencia con una punta en Bs: primero el monto en bolívares y después su equivalente en USD.
  const montosBs = montosTransferencia(m, monedaDestino);

  const acciones: ReactNode = (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      {puedeCompletar && <BotonAccion soloEnLinea icono={<CheckCircle2 size={16} />} onClick={() => setModal('cobrar')}>{(montoCobradoMesa(m) ?? 0) > 0 ? 'Cobrar el resto' : 'Completar'}</BotonAccion>}
      {manual && <BotonAccion soloEnLinea variante="secundario" icono={<Pencil size={16} />} onClick={() => setModal('editar')}>Editar</BotonAccion>}
      {(manual || puedeAnularEnvio) && <BotonAccion soloEnLinea variante="secundario" icono={<Ban size={16} />} onClick={() => setModal('anular')}>{puedeAnularEnvio ? tituloAnular : 'Anular'}</BotonAccion>}
      <BotonAccion variante="secundario" disabled={ocultar} icono={<FileDown size={16} />} onClick={() => void descargarMovimientoPDF(detalle, 'descargar', nombreCategoria, monedaDestino)}>PDF</BotonAccion>
      <CompartirBoton titulo={tituloCompartirMovimiento(m, terceroOBanca)} />
    </div>
  );

  return (
    <div className="max-w-2xl print:max-w-none">
      <EncabezadoPagina lecturas={LECTURAS.cochinito}
        migas={[{ etiqueta: volver.etiqueta, to: volver.ruta },{ etiqueta: `Movimiento ${numero}` }]}
        titulo={`Movimiento ${numero}`}
        subtitulo={formatearFecha(m.fecha)}
        acciones={acciones}
      />

      <NavegacionMovimientos ids={idsNavegacion} id={id} origen={origenExplicito} />

      {ocultar && (
        <p role="status" className="mb-4 flex items-start gap-2 rounded-lg border border-border bg-surface p-3 text-sm text-text-secondary print:hidden">
          <EyeOff size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
          Las cantidades de este movimiento están ocultas (preferencia de la Wallet): se enmascaran los montos, el historial de cambios y los comprobantes adjuntos, y el PDF no está disponible.
        </p>
      )}

      <div data-compartir-imagen className="mb-6 rounded-xl border border-border bg-surface p-4 sm:p-6 print:rounded-none print:border-0 print:bg-transparent print:p-0">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold text-text-primary">Movimiento {numero}</h2>
          <Insignia tono={m.tipo === 'ingreso' ? 'marca' : m.tipo === 'transferencia' ? 'info' : 'neutral'}>{ETIQUETA_TIPO_MOVIMIENTO[m.tipo]}</Insignia>
          {etiquetaEstadoMesa(m) && <Insignia tono={enProceso ? 'aviso' : 'exito'}>{etiquetaEstadoMesa(m)}</Insignia>}
          {m.anulado && <Insignia tono="peligro">Anulado</Insignia>}
        </div>

        {m.anulado && <BannerAnulado detalle={detalle} />}
        {enProceso && (
          <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 print:border-black print:bg-transparent print:text-black">
            <p className="font-bold">{m.mesaEstado === 'parcial' ? 'Cobro parcial: falta cobrar el resto' : 'Transferencia en proceso'}</p>
            <p>
              El dinero ya salió de {detalle.bancaOrigenNombre ?? 'la cuenta origen'}.{' '}
              {m.mesaEstado === 'parcial'
                ? `${detalle.bancaDestinoNombre ?? 'La cuenta destino'} solo recibió ${mk(`${simboloDestino} ${formatearNumero(montoCobradoMesa(m) ?? 0, 2)}`)}; el resto se acredita cuando el cambista lo entregue.`
                : `${detalle.bancaDestinoNombre ?? 'La cuenta destino'} todavía no lo recibe. Se acredita cuando se complete.`}
            </p>
          </div>
        )}

        <div className="mb-2"><Filas detalle={detalle} simboloDestino={simboloDestino} categoria={nombreCategoria} equivalenteAparte={montosBs !== null} vista={vista} /></div>

        <div className={`mt-4 border-t-2 border-brand-700 pt-3 print:border-black ${m.anulado ? 'text-text-muted line-through' : ''}`}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-lg font-semibold text-text-primary">Monto</span>
            <span className="text-2xl font-bold text-brand-700 tabular-nums">{mk(montosBs ? fmtMonto(montosBs.bs, 'VES') : fmtMonto(m.monto, m.moneda))}</span>
          </div>
          {montosBs && (
            <div className="mt-1 flex items-baseline justify-between gap-3 text-sm text-text-secondary">
              <span>Equivalente en USD{tasaDe(m) != null ? ` (${formatearNumero(tasaDe(m) as number, 2)} Bs por USD)` : ''}</span>
              <span className="font-semibold tabular-nums">{montosBs.usd != null ? mk(`USD ${formatearNumero(montosBs.usd, 2)}`) : 'Sin tasa de ese momento'}</span>
            </div>
          )}
        </div>

        {m.comprobantes.length > 0 && (ocultar
          ? <p className="mt-4 border-t border-border pt-3 text-xs text-text-secondary">{m.comprobantes.length === 1 ? 'Hay 1 comprobante adjunto' : `Hay ${m.comprobantes.length} comprobantes adjuntos`} (oculto mientras las cantidades están ocultas).</p>
          : <Galeria fotos={m.comprobantes} onAbrir={setFotoAbierta} />)}

        <LeyendaRegistro className="mt-4 text-xs text-text-muted" nombre={detalle.registradoPorNombre} instante={m.creadoEn} />

        {m.grupoId && (
          <p data-no-imagen className="mt-3 text-sm text-text-secondary print:hidden">
            Este movimiento es parte de un {etiquetaOperacion(m)}.{' '}
            {puedeAbrirOperacion && rutaOperacion && <Link to={rutaOperacion} className="font-medium text-brand-600 hover:underline">Ver el comprobante</Link>}
            {!puedeAbrirOperacion && ' Se edita o anula desde su comprobante.'}
          </p>
        )}
      </div>

      <div className="print:hidden">
        {!ocultar && <HistorialEdiciones key={`${m.id}|${m.anulado}|${m.monto}|${m.fecha}`} entidadTipo="movimiento_banca" entidadId={m.id} />}
      </div>

      {fotoAbierta != null && !ocultar && (
        <VisorFotos fotos={m.comprobantes} indice={fotoAbierta} onCambiar={setFotoAbierta} onCerrar={() => setFotoAbierta(null)} alt="Comprobante ampliado" />
      )}

      {modal === 'cobrar' && (
        <CobrarTransferenciaModal
          movimiento={m}
          bancaDestino={bancas.find(b => b.id === m.bancaDestinoId)}
          onClose={() => setModal(null)}
          onCobrado={recargar}
        />
      )}
      {modal === 'editar' && (
        <EditarMovimientoModal
          movimiento={m}
          bancas={bancas}
          onClose={() => setModal(null)}
          onGuardado={(_mov, advertencia) => {
            if (advertencia) toast.errorMsg(advertencia); else toast.exito('Movimiento actualizado.');
            recargar();
          }}
        />
      )}
      {modal === 'anular' && (
        <AnularConLlaveModal
          titulo={tituloAnular}
          entidadTipo="movimiento_banca"
          entidadId={m.id}
          etiquetaBoton={tituloAnular}
          onClose={() => setModal(null)}
          onConfirmar={async (motivo, llave) => {
            const r = puedeAnularEnvio ? await anularEnvioAlcoven(m.id, motivo) : await anularMovimiento(m.id, motivo, llave);
            if ('error' in r) return r.error;
            toast.exito(puedeAnularEnvio ? 'Envío anulado en Pronoia y ALCOVEN.' : 'Movimiento anulado.');
            recargar();
            return null;
          }}
        >
          <div className="rounded-lg border border-border bg-surface-alt p-3 text-sm">
            <p className="font-medium text-text-primary">{tx(m.descripcion || 'Movimiento sin concepto')}</p>
            <p className="text-text-secondary">{mk(fmtMonto(m.monto, m.moneda))} · {formatearFecha(m.fecha)}</p>
          </div>
          {puedeAnularEnvio ? (
            <p className="text-xs text-text-muted">Se anulan los dos asientos y se devuelven los fondos a Pronoia. La cuenta receptora debe tener saldo suficiente.</p>
          ) : <p className="text-xs text-text-muted">
            El saldo de la banca se corrige y el movimiento queda marcado como anulado en el historial (no se borra). Se rechaza si alguna banca quedaría sin fondos.
            {m.mesaCambistaId != null && ' También se anulan los asientos de esta transferencia en el estado de cuenta del cambista.'}
          </p>}
        </AnularConLlaveModal>
      )}
    </div>
  );
}

export default MovimientoDetallePage;
