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
import ListaFacturasPago from './ListaFacturasPago';
import { aplicarPagoAlaCuenta, aplicarParcialPorFactura, cajaCuadraConPago, centavos, documentosParaPagar, prepararAdelantos, type ModoPagoCobro } from './pago-cobro-aplicacion';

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
  const [facturasSeleccionadas, setFacturasSeleccionadas] = useState<string[]>(facturaInicial ? [facturaInicial] : []);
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

  const estadoBorrador = { totalEditadoManual, lineasBanca, fecha, descripcion, comprobantes, modoPago, facturasSeleccionadas };
  const hayCambiosBorrador = modoPago !== null || totalEditadoManual !== null || descripcion !== ''
    || comprobantes.length > 0 || lineasBanca.length > 1
    || lineasBanca.some(l => l.bancaId !== '' || l.montoUsd !== '' || l.referencia !== '' || (l.comprobantes?.length ?? 0) > 0);
  const borrador = useBorradorPersistente<typeof estadoBorrador & { facturaId?: string; bancaLineaTocada?: boolean }>({
    formulario: `${esProveedor ? 'pago' : 'cobro'}-registrar`,
    docId: facturaInicial ? `${entidadId}/${facturaInicial}` : entidadId,
    version: 1,
    estado: estadoBorrador,
    hayCambios: hayCambiosBorrador,
    aplicar: d => {
      const lineas = d.lineasBanca ?? [];
      setTotalEditadoManual(d.bancaLineaTocada && lineas.length === 1 ? lineas[0].montoUsd : d.totalEditadoManual ?? null);
      // Los cobros anteriores al selector se registraban como anticipos.
      setModoPago(d.modoPago ?? (d.totalEditadoManual ? (esProveedor ? 'parcial' : 'adelanto') : null));
      setFacturasSeleccionadas(d.facturasSeleccionadas ?? (d.facturaId ? [d.facturaId] : []));
      nextLineaId.current = lineas.reduce((max, l) => Math.max(max, l.id + 1), nextLineaId.current);
      setLineasBanca(lineas);
      // Una fecha vieja no se restaura en silencio: el pago/cobro nuevo lleva la fecha de hoy.
      setFecha(fechaRestaurable(d.fecha, hoyNegocio()));
      setDescripcion(d.descripcion ?? '');
      setComprobantes(d.comprobantes ?? []);
    },
    restablecer: () => {
      setTotalEditadoManual(null);
      setModoPago(null);
      setFacturasSeleccionadas([]);
      // La cuenta/caja inicia vacía: la persona la elige (obligatoria al registrar).
      setLineasBanca([lineaVacia(nextLineaId.current++)]);
      setDescripcion('');
      setComprobantes([]);
    },
  });
  // Cerrar (X o Cancelar) descarta el borrador guardado.
  const cerrar = () => { borrador.limpiar(); onClose(); };
  useCerrarConEscape(cerrar, guardando);

  const saldoCuenta = cuentaPago?.saldoActual ?? saldoActual;
  const { facturas, cargos, creditos } = documentosParaPagar(cuentaPago);
  const esParcial = modoPago === 'parcial';
  const cruceIncompleto = (modoPago === 'todo' || esParcial) && cuentaPago?.datosCruceIncompletos === true;
  const cruce = prepararAdelantos(facturas, cruceIncompleto ? [] : creditos);
  const seleccion = cruce.pendientes.filter(f => facturasSeleccionadas.includes(f.id));
  const esCrucePuro = esParcial && cruce.total > 0 && seleccion.length === 0;
  const limiteParcial = seleccion.reduce((total, factura) => total + centavos(factura.montoUsd), 0) / 100;
  const montoSugerido = esParcial && limiteParcial > 0 ? limiteParcial.toFixed(2) : '';
  const totalEditado = modoPago === 'todo' ? Math.max(0, saldoCuenta).toFixed(2)
    : esCrucePuro ? '0' : (totalEditadoManual ?? montoSugerido);
  const totalEditadoNum = Number(totalEditado) || 0;
  const modoSinSaldo = modoPago === 'todo' && saldoCuenta <= 0;
  const montoFueraLimite = esParcial && centavos(totalEditadoNum) > centavos(limiteParcial);
  const faltaElegir = !cuentaPago || !modoPago || modoSinSaldo || cruceIncompleto || (esParcial && seleccion.length === 0 && !esCrucePuro);

  const limpiarMonto = () => {
    setTotalEditadoManual(null);
    setLineasBanca(prev => prev.map(l => ({ ...l, montoUsd: '' })));
    setError(null);
  };

  const alternarFactura = (id: string) => {
    setFacturasSeleccionadas(seleccion.map(f => f.id).includes(id)
      ? seleccion.filter(f => f.id !== id).map(f => f.id)
      : [...seleccion.map(f => f.id), id]);
    limpiarMonto();
  };

  // Una sola cuenta y el total comparten el mismo importe.
  const lineasEfectivas: LineaBanca[] = lineasBanca.length === 1
    ? [{ ...lineasBanca[0], montoUsd: totalEditado }]
    : lineasBanca;
  const actualizarLinea = (id: number, cambios: Partial<LineaBanca>) =>
    setLineasBanca(prev => prev.map(l => (l.id === id ? { ...l, ...cambios } : l)));
  const accionesLineas = {
    agregar: () => setLineasBanca(prev => {
      // Materializa el monto auto-sincronizado antes de dejar de sincronizar (a partir de 2 líneas cada una se edita a mano).
      const base = prev.length === 1 ? [{ ...prev[0], montoUsd: totalEditado }] : prev;
      return [...base, lineaVacia(nextLineaId.current++)];
    }),
    quitar: (id: number) => setLineasBanca(prev => prev.filter(l => l.id !== id)),
    setBanca: (id: number, bancaId: string) => actualizarLinea(id, { bancaId }),
    setMonto: (id: number, montoUsd: string) => {
      if (lineasBanca.length > 1) actualizarLinea(id, { montoUsd });
      else if (modoPago !== 'todo') setTotalEditadoManual(montoUsd);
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
    esProveedor ? tasaDePago(l.tasaFuente ?? FUENTE_TASA_PAGO_INICIAL, tasasUsd.tasas, l.tasaManual ?? '', parseFloat(l.montoUsd)) : tasa;

  const sumaBancasUsd = lineasEfectivas.reduce((acc, l) => acc + (parseFloat(l.montoUsd) || 0), 0);
  const sumaBancasCuadra = centavos(sumaBancasUsd) === centavos(totalEditadoNum);

  const bloqueoCarga = bloqueoPorCarga(datos.fase);
  const bloqueoCategorias = !esCrucePuro && (esProveedor
    ? categoriasBloqueanPago(categorias, false)
    : categoriasBloqueanCobro(categorias, true));

  const registrar = async () => {
    if (faltaElegir) return;
    if (montoFueraLimite) return;
    const validacion = esCrucePuro ? { bancas: [], hayDinero: false } : validarPagoCobroDirecto({
      esProveedor, totalEditadoNum,
      lineas: lineasEfectivas, bancas, tasaDeLinea,
      comision: { estado: comisionDisponible.estado, disponible: comisionDisponible.disponible },
      categorias, categoriaCobroId,
    });
    if ('error' in validacion) { setError(validacion.error); return; }
    const items = esParcial ? aplicarParcialPorFactura(totalEditadoNum, seleccion, cruce)
      : modoPago === 'todo' ? aplicarPagoAlaCuenta(totalEditadoNum, cargos, creditos) : [];
    if (!cajaCuadraConPago(totalEditadoNum, validacion.bancas, items)) {
      setError(`Verifica que las cuentas sumen el total exacto. Wallet exige al menos 0,02 USD en cada tramo de ${nombreOperacion} o ${etiquetaCredito.toLowerCase()}.`);
      return;
    }
    const datosEnvio = {
      esProveedor, entidadId, bancas: validacion.bancas, items, soloFacturas: esParcial || undefined,
      esCrucePuro, hayDinero: validacion.hayDinero,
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
    if ((!esCrucePuro && bloqueoCarga) || !envio.iniciar()) return;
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
            {!esCrucePuro && <AvisoCargaPago fase={datos.fase} mensajeError={datos.mensajeError} onReintentar={datos.reintentar} />}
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
                    disabled={!cuentaPago || (modo === 'todo' && saldoCuenta <= 0)}
                    onClick={() => { if (modoPago !== modo) { setModoPago(modo); limpiarMonto(); } }}
                    className="min-h-11 rounded-lg border border-border px-3 text-sm font-medium aria-pressed:border-brand-600 aria-pressed:bg-brand-50 disabled:opacity-50">
                    {etiqueta}
                  </button>
                ))}
              </div>
              {cuentaPago && saldoCuenta <= 0 && <p className="text-sm text-text-muted">La cuenta no tiene saldo pendiente de {nombreOperacion}.</p>}
              {cruceIncompleto && <p role="alert" className="text-sm text-red-600">No se pudieron verificar los créditos disponibles. Cierra el formulario y vuelve a abrirlo.</p>}
              {esParcial && cruce.total > 0 && (
                <p className="text-xs text-text-secondary">{fmt(cruce.total)} USD de {etiquetaCredito.toLowerCase()} se aplicarán primero a las facturas más antiguas.</p>
              )}
              {esParcial && <ListaFacturasPago facturas={cruce.pendientes} seleccionadas={facturasSeleccionadas} onToggle={alternarFactura} />}
            </fieldset>
            {modoPago && !esCrucePuro && (
              <label className={labelClass}>
                Monto a {verbo} (USD)
                <input type="number" inputMode="decimal" step="0.01" min="0.01" required
                  readOnly={modoPago === 'todo'}
                  max={esParcial ? limiteParcial : undefined}
                  value={totalEditado} onChange={e => setTotalEditadoManual(e.target.value)} className={inputClass} />
              </label>
            )}
            {esParcial && seleccion.length > 0 && <p className="text-xs text-text-secondary">Máximo según las facturas seleccionadas {fmt(limiteParcial)} USD</p>}

            {!esCrucePuro && <SeccionBancasPago
              etiqueta={esProveedor ? 'Cuenta de origen' : 'Cuenta de destino'} esProveedor={esProveedor} bancas={bancas}
              lineas={lineasEfectivas} tasaBcv={tasa} tasasUsd={tasasUsd} comisionEstado={comisionDisponible.estado}
              tasaDeLinea={tasaDeLinea} acciones={accionesLineas} onReintentarComision={comisionDisponible.reintentar}
              sumaUsd={sumaBancasUsd} totalUsd={totalEditadoNum} cuadra={sumaBancasCuadra}
              montoSoloLectura={modoPago === 'todo' && lineasEfectivas.length === 1}
            />}

            <div>
              <label className={labelClass}>Fecha</label>
              <input type="date" required value={fecha} onChange={e => setFecha(e.target.value)} className={inputClass} />
            </div>

            {!esCrucePuro && <AvisoCategoriasCobro cargando={categorias.cargando} fallo={categorias.fallo} onReintentar={categorias.reintentar} esPago={esProveedor} />}
            {!esCrucePuro && (esProveedor ? categorias.opciones.length > 0 : cobroPideCategoria(categorias.opciones, true)) &&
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

            {!esCrucePuro && <FotoMultiplePicker
              fotos={comprobantes}
              onAgregar={agregarComprobantes}
              onQuitar={quitarComprobante}
              label={`Comprobante ${lineasEfectivas.length > 1 ? 'general ' : ''}del ${esProveedor ? 'pago' : 'cobro'} (opcional)`}
            />}
          </div>

          {/* Pie fijo: el total y el botón de registrar siempre a la vista, también con el teclado abierto en el celular. */}
          <div className="shrink-0 border-t border-border bg-surface p-4 space-y-2 rounded-b-2xl">
            {(error || montoFueraLimite) && (
              <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 max-h-24 overflow-y-auto">
                <p className="text-red-600 text-sm">{montoFueraLimite ? `El monto supera el saldo de las facturas seleccionadas (${fmt(limiteParcial)} USD).` : error}</p>
              </div>
            )}
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-text-secondary">Total a {verbo}</span>
              <span className="text-lg font-bold text-text-primary">${fmt(totalEditadoNum)}</span>
            </div>
            {!esCrucePuro && bloqueoCarga && datos.fase === 'cargando' && <p className="text-xs text-text-muted">{bloqueoCarga}</p>}
            <div className="flex gap-3">
              <button type="button" onClick={cerrar} className="flex-1 min-h-11 border border-border rounded-lg text-sm font-medium text-text-secondary hover:bg-surface-hover transition-colors">
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardando || (!esCrucePuro && bloqueoCarga !== null) || bloqueoCategorias || faltaElegir || montoFueraLimite}
                className="flex-1 min-h-11 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition-colors disabled:opacity-50"
              >
                {guardando ? 'Registrando...' : esCrucePuro ? `Aplicar ${etiquetaCredito.toLowerCase()}` : etiquetaAccion}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export default PagoCobroModal;
