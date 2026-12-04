import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { ResultadoCobroMultiple } from '../../services/cobro-service';
import { obtenerCuentaParaPago, type EstadoCuenta, type TipoEntidad } from '../../services/estado-cuenta-service';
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
import { aplicarPagoAlaCuenta, cajaCuadraConPago, centavos, documentosParaPagar, type DestinoPagoParcial, type ModoPagoCobro } from './pago-cobro-aplicacion';

interface Props {
  tipoEntidad: TipoEntidad;
  entidadId: string;
  /** Nombre del proveedor/cliente: se muestra arriba del modal para saber a quién se le registra. */
  nombreEntidad: string;
  saldoActual: number;
  facturaInicial?: string;
  onClose: () => void;
  onRegistrado: (resultado: ResultadoCobroMultiple) => void;
}

const lineaVacia = (id: number): LineaBanca => ({ id, bancaId: '', montoUsd: '', referencia: '' });
const inputClass = 'w-full px-3 py-2.5 bg-surface-alt border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent';
const labelClass = 'block text-xs font-medium text-text-secondary mb-1';

/** "Registrar pago" (proveedor) / "Registrar cobro" (cliente) — misma
 *  pantalla (Bloque 45), la única diferencia real es el sentido del dinero
 *  (sale de una banca vs entra a una banca) y a qué RPC/tabla apunta. */
function PagoCobroModal({ tipoEntidad, entidadId, nombreEntidad, saldoActual, facturaInicial, onClose, onRegistrado }: Props) {
  const esProveedor = tipoEntidad === 'proveedor';
  const verbo = esProveedor ? 'pagar' : 'cobrar';
  const etiquetaAccion = esProveedor ? 'Registrar pago' : 'Registrar cobro';
  const nombreOperacion = esProveedor ? 'pago' : 'cobro';
  const etiquetaCredito = esProveedor ? 'Adelanto' : 'Anticipo';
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
  const [modoPago, setModoPago] = useState<ModoPagoCobro | null>(facturaInicial ? 'parcial' : null);
  const [destinoParcial, setDestinoParcial] = useState<DestinoPagoParcial>('factura');
  const [facturaId, setFacturaId] = useState(facturaInicial ?? '');
  const [cuentaPago, setCuentaPago] = useState<EstadoCuenta | null>(null);
  const [errorCuenta, setErrorCuenta] = useState(false);
  const [intentoCuenta, setIntentoCuenta] = useState(0);
  useEffect(() => {
    let vigente = true;
    const cargarCuenta = async () => {
      try {
        const cuenta = await obtenerCuentaParaPago(tipoEntidad, entidadId);
        if (vigente) setCuentaPago(cuenta);
      } catch {
        if (vigente) setErrorCuenta(true);
      }
    };
    void cargarCuenta();
    return () => { vigente = false; };
  }, [tipoEntidad, entidadId, intentoCuenta]);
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
  const ultimoIntentoEnviado = useRef<string | null>(null);
  const agregarComprobantes = (files: File[]) => {
    const { validos, errores } = filtrarComprobantes(files, comprobantes.length);
    setError(errores.length > 0 ? errores.join(' ') : null);
    setComprobantes(prev => [...prev, ...validos.map(fotoLocalDeFile)]);
  };
  const quitarComprobante = (idx: number) => setComprobantes(prev => prev.filter((_, i) => i !== idx));

  const estadoBorrador = { totalEditadoManual, lineasBanca, bancaLineaTocada, fecha, descripcion, comprobantes, modoPago, destinoParcial, facturaId };
  const hayCambiosBorrador = modoPago !== null || totalEditadoManual !== null || descripcion !== ''
    || comprobantes.length > 0 || bancaLineaTocada || lineasBanca.length > 1
    || lineasBanca.some(l => l.bancaId !== '' || l.montoUsd !== '' || l.referencia !== '' || (l.comprobantes?.length ?? 0) > 0);
  const borrador = useBorradorPersistente<typeof estadoBorrador>({
    formulario: `${esProveedor ? 'pago' : 'cobro'}-registrar`,
    docId: facturaInicial ? `${entidadId}/${facturaInicial}` : entidadId,
    version: 1,
    estado: estadoBorrador,
    hayCambios: hayCambiosBorrador,
    aplicar: d => {
      setTotalEditadoManual(d.totalEditadoManual ?? null);
      // Los cobros anteriores al selector se registraban como anticipos.
      setModoPago(d.modoPago ?? (d.totalEditadoManual ? (esProveedor ? 'parcial' : 'adelanto') : null));
      setDestinoParcial(d.destinoParcial ?? 'abono');
      setFacturaId(d.facturaId ?? '');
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
      setModoPago(null);
      setDestinoParcial('factura');
      setFacturaId('');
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

  const saldoCuenta = cuentaPago?.saldoActual ?? saldoActual;
  const { facturas, cargos, creditos } = documentosParaPagar(cuentaPago);
  const facturaSeleccionada = facturas.find(f => f.id === facturaId);
  const esPagoFactura = modoPago === 'parcial' && destinoParcial === 'factura';
  const limiteParcial = Math.min(saldoCuenta, esPagoFactura ? (facturaSeleccionada?.montoUsd ?? 0) : saldoCuenta);
  const montoSugerido = esPagoFactura && facturaSeleccionada ? Math.max(0, limiteParcial).toFixed(2) : '';
  const totalEditado = modoPago === 'todo' ? Math.max(0, saldoCuenta).toFixed(2) : (totalEditadoManual ?? montoSugerido);
  const totalEditadoNum = Number(totalEditado) || 0;
  const modoSinSaldo = (modoPago === 'todo' || modoPago === 'parcial') && saldoCuenta <= 0;
  const cruceIncompleto = modoPago === 'todo' && cuentaPago?.datosCruceIncompletos === true;
  const faltaElegir = !cuentaPago || !modoPago || modoSinSaldo || cruceIncompleto || (esPagoFactura && !facturaSeleccionada);

  const limpiarMonto = () => {
    setTotalEditadoManual(null);
    setBancaLineaTocada(false);
    setLineasBanca(prev => prev.map(l => ({ ...l, montoUsd: '' })));
    setError(null);
  };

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
    if (faltaElegir) return;
    if (modoPago === 'parcial' && centavos(totalEditadoNum) > centavos(limiteParcial)) {
      setError(`El monto supera el saldo disponible (${fmt(limiteParcial)} USD).`);
      return;
    }
    const validacion = validarPagoCobroDirecto({
      esProveedor, totalEditadoNum,
      lineas: lineasEfectivas, bancas, tasaDeLinea,
      comision: { estado: comisionDisponible.estado, disponible: comisionDisponible.disponible },
      categorias, categoriaCobroId,
    });
    if ('error' in validacion) { setError(validacion.error); return; }
    const items = esPagoFactura && facturaSeleccionada
      ? [{ tipo: 'factura' as const, id: facturaSeleccionada.id, montoUsd: totalEditadoNum }]
      : modoPago === 'todo' || modoPago === 'parcial'
        ? aplicarPagoAlaCuenta(totalEditadoNum, cargos, modoPago === 'todo' ? creditos : [])
        : [];
    if (!cajaCuadraConPago(totalEditadoNum, validacion.bancas, items)) {
      setError(`Verifica que las cuentas sumen el total exacto. Wallet exige al menos 0,02 USD en cada tramo de ${nombreOperacion} o ${etiquetaCredito.toLowerCase()}.`);
      return;
    }
    const datosEnvio = {
      esProveedor, entidadId, bancas: validacion.bancas, items, esCrucePuro: false, hayDinero: validacion.hayDinero,
      totalEditadoNum, descripcion: descripcion.trim(), fecha, comprobantes,
      comprobantesBanca: fotosPorBanca(lineasEfectivas), categoriaOpciones: categorias.opciones, categoriaCobroId,
    };
    // Misma clave mientras no cambien los datos: un reintento tras un corte no duplica el registro.
    const intentoId = envio.idPara(huellaPagoCobro(datosEnvio));
    if (modoPago !== 'adelanto' && ultimoIntentoEnviado.current !== intentoId) {
      try {
        const actualizado = await obtenerCuentaParaPago(tipoEntidad, entidadId);
        if (actualizado.saldoActual !== saldoCuenta
          || actualizado.datosCruceIncompletos !== cuentaPago?.datosCruceIncompletos
          || JSON.stringify(documentosParaPagar(actualizado)) !== JSON.stringify({ facturas, cargos, creditos })) {
          setCuentaPago(actualizado);
          setError('El estado de cuenta cambió. Revisa el saldo y el monto antes de registrar.');
          return;
        }
      } catch {
        setError('No se pudo verificar el saldo. Vuelve a intentar.');
        return;
      }
    }
    ultimoIntentoEnviado.current = intentoId;
    const resultado = await enviarPagoCobro(datosEnvio, intentoId);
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
            <fieldset disabled={guardando} className="space-y-3">
              <legend className={labelClass}>Tipo de {nombreOperacion}</legend>
              <p className="text-sm text-text-secondary">Saldo actual de la cuenta <strong className="text-text-primary">{fmt(saldoCuenta)} USD</strong></p>
              {errorCuenta && (
                <p role="alert" className="text-sm text-red-600">
                  No se pudo actualizar el saldo.{' '}
                  <button type="button" className="underline" onClick={() => { setErrorCuenta(false); setIntentoCuenta(n => n + 1); }}>Reintentar saldo</button>
                </p>
              )}
              {!cuentaPago && !errorCuenta && <p role="status" className="text-sm text-text-muted">Actualizando saldo…</p>}
              <div className="flex flex-wrap gap-2">
                {([['todo', esProveedor ? 'Pagar todo' : 'Cobrar todo'], ['parcial', esProveedor ? 'Pago parcial' : 'Cobro parcial'], ['adelanto', etiquetaCredito]] as const).map(([modo, etiqueta]) => (
                  <button key={modo} type="button" aria-pressed={modoPago === modo}
                    disabled={!cuentaPago || (modo !== 'adelanto' && saldoCuenta <= 0)}
                    onClick={() => { if (modoPago !== modo) { setModoPago(modo); limpiarMonto(); } }}
                    className="min-h-11 rounded-lg border border-border px-3 text-sm font-medium aria-pressed:border-brand-600 aria-pressed:bg-brand-50 disabled:opacity-50">
                    {etiqueta}
                  </button>
                ))}
              </div>
              {cuentaPago && saldoCuenta <= 0 && <p className="text-sm text-text-muted">La cuenta no tiene saldo pendiente de {nombreOperacion}.</p>}
              {cruceIncompleto && <p role="alert" className="text-sm text-red-600">No se pudieron verificar los créditos disponibles. Cierra el formulario y vuelve a abrirlo.</p>}
              {modoPago === 'parcial' && (
                <label className={labelClass}>Cómo aplicar el {nombreOperacion} parcial
                  <select className={inputClass} value={destinoParcial} onChange={e => { setDestinoParcial(e.target.value === 'factura' ? 'factura' : 'abono'); limpiarMonto(); }}>
                    <option value="factura">{esProveedor ? 'Pagar factura' : 'Cobrar factura'}</option>
                    <option value="abono">Abonar un monto</option>
                  </select>
                </label>
              )}
              {esPagoFactura && (
                <label className={labelClass}>Factura pendiente
                  <select className={inputClass} required value={facturaId} onChange={e => { setFacturaId(e.target.value); limpiarMonto(); }}>
                    <option value="">{facturas.length ? 'Elige una factura' : 'No hay facturas pendientes'}</option>
                    {facturas.map(f => <option key={f.id} value={f.id}>{f.referencia ?? f.id} · {fmt(f.montoUsd)} USD pendiente</option>)}
                  </select>
                </label>
              )}
            </fieldset>
            {modoPago && (
              <label className={labelClass}>
                Monto a {verbo} (USD)
                <input type="number" inputMode="decimal" step="0.01" min="0.01" required
                  readOnly={modoPago === 'todo'}
                  max={modoPago === 'parcial' && limiteParcial > 0 ? limiteParcial : undefined}
                  value={totalEditado} onChange={e => setTotalEditadoManual(e.target.value)} className={inputClass} />
              </label>
            )}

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
                disabled={guardando || bloqueoCarga !== null || bloqueoCategorias || faltaElegir}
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
