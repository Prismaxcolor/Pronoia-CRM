import { useCallback, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { ResultadoCobroMultiple } from '../../services/cobro-service';
import type { TipoEntidad } from '../../services/estado-cuenta-service';
import { fotoLocalDeFile, type FotoLocal } from '../../lib/foto-picker';
import { filtrarComprobantes } from '../../lib/comprobante-imagen';
import { fechaRestaurable } from '../../lib/borrador-vigentes';
import { hoyNegocio } from '../../lib/fecha-negocio';
import FotoMultiplePicker from '../../components/FotoMultiplePicker';
import AvisoBorrador from '../../components/AvisoBorrador';
import { useBorradorPersistente } from '../../hooks/use-borrador-persistente';
import { useCerrarConEscape } from '../../hooks/use-cerrar-con-escape';
import { useIntentoEnvio } from '../../hooks/use-intento-envio';
import { useTasasUsd } from '../cochinito/useTasasUsd';
import { useComisionDisponible } from '../cochinito/useComisionDisponible';
import CategoriaCobroBotones from './CategoriaCobroBotones';
import { useCategoriasCobro } from './useCategoriasCobro';
import AvisoCategoriasCobro from './AvisoCategoriasCobro';
import { categoriasBloqueanCobro, categoriasBloqueanPago, cobroPideCategoria } from './categoria-cobro';
import type { LineaBanca } from './FilaBancaPago';
import { FUENTE_TASA_PAGO_INICIAL, tasaDePago } from './pago-bs-tasa';
import { fmt } from './pago-cobro-formato';
import { bloqueoPorCarga } from './pago-cobro-carga';
import { validarPagoCobroDirecto } from './pago-cobro-validacion';
import { enviarPagoCobro, huellaPagoCobro } from './pago-cobro-envio';
import { fotosPorBanca } from './pago-cobro-comprobantes';
import { usePagoCobroDatos } from './usePagoCobroDatos';
import AvisoCargaPago from './AvisoCargaPago';
import SeccionBancasPago from './SeccionBancasPago';

interface Props {
  tipoEntidad: TipoEntidad;
  entidadId: string;
  /** Nombre del proveedor/cliente: se muestra arriba del modal para saber a quién se le registra. */
  nombreEntidad: string;
  onClose: () => void;
  onRegistrado: (resultado: ResultadoCobroMultiple) => void;
}

const lineaVacia = (id: number): LineaBanca => ({ id, bancaId: '', montoUsd: '', referencia: '' });
const inputClass = 'w-full px-3 py-2.5 bg-surface-alt border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent';
const labelClass = 'block text-xs font-medium text-text-secondary mb-1';

/** "Registrar pago" (proveedor) / "Registrar cobro" (cliente) — misma
 *  pantalla (Bloque 45), la única diferencia real es el sentido del dinero
 *  (sale de una banca vs entra a una banca) y a qué RPC/tabla apunta. */
function PagoCobroModal({ tipoEntidad, entidadId, nombreEntidad, onClose, onRegistrado }: Props) {
  const esProveedor = tipoEntidad === 'proveedor';
  const verbo = esProveedor ? 'pagar' : 'cobrar';
  const etiquetaAccion = esProveedor ? 'Registrar pago' : 'Registrar cobro';
  const tituloId = useId();

  const nextLineaId = useRef(0);
  const [lineasBanca, setLineasBanca] = useState<LineaBanca[]>([]);
  // Si ya hay líneas (borrador restaurado) se conservan; solo se crea la inicial cuando no hay ninguna.
  const iniciarLineas = useCallback(() => {
    setLineasBanca(prev => (prev.length > 0 ? prev : [lineaVacia(nextLineaId.current++)]));
  }, []);
  const datos = usePagoCobroDatos(iniciarLineas);
  const { bancas, tasa } = datos;
  // Pago a proveedor en Bs: tasas Binance/BCV (las del Wallet) para elegir con cuál calcular, y comisión bancaria del Wallet.
  const tasasUsd = useTasasUsd(esProveedor);
  const comisionDisponible = useComisionDisponible(esProveedor);
  const [totalEditadoManual, setTotalEditadoManual] = useState<string | null>(null);
  /** Solo aplica mientras hay una única línea: si es true, el usuario ya
   *  editó el monto a mano y deja de auto-sincronizarse con el total. */
  const [bancaLineaTocada, setBancaLineaTocada] = useState(false);

  const [fecha, setFecha] = useState(hoyNegocio());
  const [descripcion, setDescripcion] = useState('');
  const [comprobantes, setComprobantes] = useState<FotoLocal[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const categorias = useCategoriasCobro(true, esProveedor ? 'pago' : 'cobro');
  const [categoriaCobroId, setCategoriaCobroId] = useState<string | null>(null);
  const envio = useIntentoEnvio();
  const agregarComprobantes = (files: File[]) => {
    const { validos, errores } = filtrarComprobantes(files, comprobantes.length);
    setError(errores.length > 0 ? errores.join(' ') : null);
    setComprobantes(prev => [...prev, ...validos.map(fotoLocalDeFile)]);
  };
  const quitarComprobante = (idx: number) => setComprobantes(prev => prev.filter((_, i) => i !== idx));

  const estadoBorrador = { totalEditadoManual, lineasBanca, bancaLineaTocada, fecha, descripcion, comprobantes };
  const hayCambiosBorrador = totalEditadoManual !== null || descripcion !== ''
    || comprobantes.length > 0 || bancaLineaTocada || lineasBanca.length > 1
    || lineasBanca.some(l => l.bancaId !== '' || l.montoUsd !== '' || l.referencia !== '' || (l.comprobantes?.length ?? 0) > 0);
  const borrador = useBorradorPersistente<typeof estadoBorrador>({
    formulario: `${esProveedor ? 'pago' : 'cobro'}-registrar`,
    docId: entidadId,
    version: 1,
    estado: estadoBorrador,
    hayCambios: hayCambiosBorrador,
    aplicar: d => {
      setTotalEditadoManual(d.totalEditadoManual ?? null);
      const lineas = d.lineasBanca ?? [];
      nextLineaId.current = lineas.reduce((max, l) => Math.max(max, l.id + 1), nextLineaId.current);
      setLineasBanca(lineas);
      setBancaLineaTocada(!!d.bancaLineaTocada);
      // Una fecha vieja no se restaura en silencio: el pago/cobro nuevo lleva la fecha de hoy.
      setFecha(fechaRestaurable(d.fecha, hoyNegocio()));
      setDescripcion(d.descripcion ?? '');
      setComprobantes(d.comprobantes ?? []);
    },
    restablecer: () => {
      setTotalEditadoManual(null);
      // La cuenta/caja inicia vacía: la persona la elige (obligatoria al registrar).
      setLineasBanca([lineaVacia(nextLineaId.current++)]);
      setBancaLineaTocada(false);
      setDescripcion('');
      setComprobantes([]);
    },
  });
  // Cerrar (X o Cancelar) descarta el borrador guardado.
  const cerrar = () => { borrador.limpiar(); onClose(); };
  useCerrarConEscape(cerrar, guardando);

  const totalEditado = totalEditadoManual ?? '';
  const totalEditadoNum = Number(totalEditado) || 0;

  // Con una sola banca, su monto se muestra igual al total (mismo
  // comportamiento que antes de agregar multi-banco) mientras no se toque a
  // mano — derivado en cada render, no vive en el estado de la línea.
  const lineasEfectivas: LineaBanca[] = lineasBanca.length === 1 && !bancaLineaTocada
    ? [{ ...lineasBanca[0], montoUsd: totalEditado }]
    : lineasBanca;
  const actualizarLinea = (id: number, cambios: Partial<LineaBanca>) =>
    setLineasBanca(prev => prev.map(l => (l.id === id ? { ...l, ...cambios } : l)));
  const accionesLineas = {
    agregar: () => setLineasBanca(prev => {
      // Materializa el monto auto-sincronizado antes de dejar de sincronizar (a partir de 2 líneas cada una se edita a mano).
      const base = prev.length === 1 && !bancaLineaTocada ? [{ ...prev[0], montoUsd: totalEditado }] : prev;
      return [...base, lineaVacia(nextLineaId.current++)];
    }),
    quitar: (id: number) => setLineasBanca(prev => prev.filter(l => l.id !== id)),
    setBanca: (id: number, bancaId: string) => actualizarLinea(id, { bancaId }),
    setMonto: (id: number, montoUsd: string) => {
      actualizarLinea(id, { montoUsd });
      if (lineasBanca.length === 1) setBancaLineaTocada(true);
    },
    setReferencia: (id: number, referencia: string) => actualizarLinea(id, { referencia }),
    setCampos: actualizarLinea,
    agregarComprobantes: (id: number, files: File[]) => {
      const actuales = lineasBanca.find(l => l.id === id)?.comprobantes ?? [];
      const { validos, errores } = filtrarComprobantes(files, actuales.length);
      setError(errores.length > 0 ? errores.join(' ') : null);
      actualizarLinea(id, { comprobantes: [...actuales, ...validos.map(fotoLocalDeFile)] });
    },
    quitarComprobante: (id: number, idx: number) => {
      const actuales = lineasBanca.find(l => l.id === id)?.comprobantes ?? [];
      actualizarLinea(id, { comprobantes: actuales.filter((_, i) => i !== idx) });
    },
  };
  /** Bs por USD de una línea: en el pago a proveedor la que se eligió (Binance, BCV o manual); en el cobro, la BCV de siempre. */
  const tasaDeLinea = (l: LineaBanca): number | null =>
    esProveedor ? tasaDePago(l.tasaFuente ?? FUENTE_TASA_PAGO_INICIAL, tasasUsd.tasas, l.tasaManual ?? '') : tasa;

  const sumaBancasUsd = lineasEfectivas.reduce((acc, l) => acc + (parseFloat(l.montoUsd) || 0), 0);
  const sumaBancasCuadra = Math.abs(sumaBancasUsd - totalEditadoNum) <= 0.01;

  const bloqueoCarga = bloqueoPorCarga(datos.fase);
  const bloqueoCategorias = esProveedor
    ? categoriasBloqueanPago(categorias, false)
    : categoriasBloqueanCobro(categorias, true);

  const registrar = async () => {
    const validacion = validarPagoCobroDirecto({
      esProveedor, totalEditadoNum,
      lineas: lineasEfectivas, bancas, tasaDeLinea,
      comision: { estado: comisionDisponible.estado, disponible: comisionDisponible.disponible },
      categorias, categoriaCobroId,
    });
    if ('error' in validacion) { setError(validacion.error); return; }
    const datosEnvio = {
      esProveedor, entidadId, bancas: validacion.bancas, items: [], esCrucePuro: false, hayDinero: validacion.hayDinero,
      totalEditadoNum, descripcion: descripcion.trim(), fecha, comprobantes,
      comprobantesBanca: fotosPorBanca(lineasEfectivas), categoriaOpciones: categorias.opciones, categoriaCobroId,
    };
    // Misma clave mientras no cambien los datos: un reintento tras un corte no duplica el registro.
    const resultado = await enviarPagoCobro(datosEnvio, envio.idPara(huellaPagoCobro(datosEnvio)));
    if ('error' in resultado) { setError(resultado.error); return; }
    envio.renovar();
    borrador.limpiar();
    onRegistrado(resultado.resultado);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bloqueoCarga || !envio.iniciar()) return;
    setError(null);
    setGuardando(true);
    try { await registrar(); } finally { setGuardando(false); envio.terminar(); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby={tituloId} className="bg-surface rounded-2xl shadow-xl w-full max-w-lg max-h-[90dvh] flex flex-col">
        <div className="flex items-center justify-between p-5 border-b border-border shrink-0">
          <div>
            <h2 id={tituloId} className="text-lg font-bold text-text-primary">{etiquetaAccion}</h2>
            <p className="text-sm font-semibold text-brand-700 break-words">{esProveedor ? 'Proveedor' : 'Cliente'}: {nombreEntidad}</p>
          </div>
          <button type="button" onClick={cerrar} aria-label="Cerrar" className="text-text-muted hover:text-text-primary transition-colors p-2 -m-2">
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
          <div className="overflow-y-auto p-5 space-y-4 flex-1 min-h-0">
            <AvisoBorrador formulario={esProveedor ? 'este pago' : 'este cobro'} aviso={borrador.aviso} onDescartar={borrador.descartar} onCerrar={borrador.cerrarAviso} />
            <AvisoCargaPago fase={datos.fase} mensajeError={datos.mensajeError} onReintentar={datos.reintentar} />
            <label className={labelClass}>
              Monto a {verbo} (USD)
              <input type="number" inputMode="decimal" step="0.01" min="0.01" required
                value={totalEditado} onChange={e => setTotalEditadoManual(e.target.value)} className={inputClass} />
            </label>

            <SeccionBancasPago
              etiqueta={esProveedor ? 'Cuenta de origen' : 'Cuenta de destino'} esProveedor={esProveedor} bancas={bancas}
              lineas={lineasEfectivas} tasaBcv={tasa} tasasUsd={tasasUsd} comisionEstado={comisionDisponible.estado}
              tasaDeLinea={tasaDeLinea} acciones={accionesLineas} onReintentarComision={comisionDisponible.reintentar}
              sumaUsd={sumaBancasUsd} totalUsd={totalEditadoNum} cuadra={sumaBancasCuadra}
            />

            <div>
              <label className={labelClass}>Fecha</label>
              <input type="date" required value={fecha} onChange={e => setFecha(e.target.value)} className={inputClass} />
            </div>

            <AvisoCategoriasCobro cargando={categorias.cargando} fallo={categorias.fallo} onReintentar={categorias.reintentar} esPago={esProveedor} />
            {(esProveedor ? categorias.opciones.length > 0 : cobroPideCategoria(categorias.opciones, true)) &&
              <CategoriaCobroBotones opciones={categorias.opciones} valor={categoriaCobroId} onChange={setCategoriaCobroId} disabled={guardando} opcional={esProveedor} />}

            <div>
              <label className={labelClass}>Descripción <span className="text-text-muted">(opcional)</span></label>
              <input
                type="text" maxLength={300}
                value={descripcion}
                onChange={e => setDescripcion(e.target.value)}
                className={inputClass}
              />
            </div>

            <FotoMultiplePicker
              fotos={comprobantes}
              onAgregar={agregarComprobantes}
              onQuitar={quitarComprobante}
              label={`Comprobante ${lineasEfectivas.length > 1 ? 'general ' : ''}del ${esProveedor ? 'pago' : 'cobro'} (opcional)`}
            />
          </div>

          {/* Pie fijo: el total y el botón de registrar siempre a la vista, también con el teclado abierto en el celular. */}
          <div className="shrink-0 border-t border-border bg-surface p-4 space-y-2 rounded-b-2xl">
            {error && (
              <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 max-h-24 overflow-y-auto">
                <p className="text-red-600 text-sm">{error}</p>
              </div>
            )}
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-text-secondary">Total a {verbo}</span>
              <span className="text-lg font-bold text-text-primary">${fmt(totalEditadoNum)}</span>
            </div>
            {bloqueoCarga && datos.fase === 'cargando' && <p className="text-xs text-text-muted">{bloqueoCarga}</p>}
            <div className="flex gap-3">
              <button type="button" onClick={cerrar} className="flex-1 min-h-11 border border-border rounded-lg text-sm font-medium text-text-secondary hover:bg-surface-hover transition-colors">
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardando || bloqueoCarga !== null || bloqueoCategorias}
                className="flex-1 min-h-11 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition-colors disabled:opacity-50"
              >
                {guardando ? 'Registrando...' : etiquetaAccion}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export default PagoCobroModal;
