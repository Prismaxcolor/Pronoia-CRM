import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Banca } from '@shared/types/index.js';
import { useAuth } from '../../../hooks/use-auth-context';
import { useToast } from '../../../hooks/use-toast-context';
import { useLiberarVistasPrevias } from '../../../hooks/use-liberar-vistas-previas';
import { hoyNegocio } from '../../../lib/fecha-negocio';
import { colorDeBanca } from '../../../lib/color-banca';
import { fotoLocalDeFile, type FotoLocal } from '../../../lib/foto-picker';
import { filtrarComprobantes } from '../../../lib/comprobante-imagen';
import { obtenerProveedores } from '../../../services/proveedor-service';
import { obtenerClientes } from '../../../services/cliente-service';
import { bancasEditables } from '../../usuarios/acceso-bancas';
import { useWalletPrefsOpcional } from '../../wallet/wallet-prefs';
import { useComisionDisponible } from '../useComisionDisponible';
import { useTransferenciaMesa } from '../useTransferenciaMesa';
import {
  bloqueoPorComision, llevaDeOpcion, mostrarAvisoMesaSinComision, ofrecerComision, planDeComision, type OpcionComision,
} from '../comision-formulario';
import type { EstadoTasasUsd } from '../equivalente-usd';
import { formatearNumero } from '../../../lib/formato';
import { MENSAJE_FALTA_CATEGORIA, type ErrorFormulario } from '../validar-movimiento';
import { enviarMovimiento, MENSAJE_ERROR_INESPERADO, type ResultadoEnvio } from './enviar-movimiento';
import { TEXTO_CONFIRMAR_DESCARTE, cuerpoParaEnviar, ejecutarSinFallar, type CuerpoEnvio } from './intentos-logica';
import { useMontoDestino } from './useMontoDestino';
import { useCategoriaMovimiento } from './useCategoriaMovimiento';
import { useIntentoEnvio } from './useIntentoEnvio';
import { usePersonaMovimiento } from './usePersonaMovimiento';
import { asignarTrasGuardar, MENSAJE_ETIQUETA_FALLIDA } from './persona-logica';
import { asignarEntidades } from '../../../services/entidades-wallet-service';
import {
  AVISO_RESULTADO_DESCONOCIDO, cuentaInicial, leerMonto, leerUltimaCuenta, montoParaVistaPrevia, planComisionAuto, primerProblema,
  recordarUltimaCuenta, resumenMonto, tipoCategoriaDe, tipoDeInicial, vistaDelProblema, type TipoInicial, type TipoMovimiento, type VistaModal,
} from './movimiento-logica';

export interface Entidad { id: string; nombre: string; activo: boolean; fotos?: string[] }

export interface ParamsFormulario {
  bancas: Banca[];
  tasasUsd: EstadoTasasUsd;
  bancaInicialId?: string;
  tipoInicial?: TipoInicial;
  onCreado: () => void;
  /** Cierra el modal (se usa al descartar un envío en duda). */
  onClose: () => void;
}

export const MENSAJE_EXITO = 'Registro creado exitosamente';
const DURACION_AVISO_DUDA_MS = 20_000;
const TEXTO_CONFIRMAR_LIBERAR = '¿Confirmas que revisaste Registros y el movimiento NO aparece? Si sí aparece y continúas, se duplicará.';

/** Proveedores y clientes activos para la atribución opcional (egreso = adelanto a proveedor, ingreso = anticipo de cliente). */
function useAtribucion() {
  const [proveedores, setProveedores] = useState<Entidad[]>([]);
  const [clientes, setClientes] = useState<Entidad[]>([]);
  const [entidadId, setEntidadId] = useState('');
  useEffect(() => {
    // Si no cargan, la atribución (opcional) queda vacía: el movimiento se puede registrar igual.
    obtenerProveedores().then(lista => setProveedores(lista.filter(p => p.activo))).catch(() => undefined);
    obtenerClientes().then(lista => setClientes(lista.filter(c => c.activo))).catch(() => undefined);
  }, []);
  return { proveedores, clientes, entidadId, setEntidadId };
}

/** Comprobantes (imágenes) del movimiento, con su validación y liberación de vistas previas. */
function useComprobantes(avisar: (error: string | null) => void) {
  const [comprobantes, setComprobantes] = useState<FotoLocal[]>([]);
  useLiberarVistasPrevias(comprobantes);
  const agregar = (files: File[]) => {
    const { validos, errores } = filtrarComprobantes(files, comprobantes.length);
    avisar(errores.length > 0 ? errores.join(' ') : null);
    setComprobantes(prev => [...prev, ...validos.map(fotoLocalDeFile)]);
  };
  const quitar = (idx: number) => setComprobantes(prev => prev.filter((_, i) => i !== idx));
  return { comprobantes, agregar, quitar };
}

/** Lo que se calcula a partir de lo escrito: monto, monedas, monto destino y las comisiones (bancaria Sí/No y automática). */
function useCalculos(
  tipo: TipoMovimiento, bancaActual: Banca | undefined, bancaDestino: Banca | undefined, montoTexto: string, opcionComision: OpcionComision,
) {
  const mesa = useTransferenciaMesa();
  const comision = useComisionDisponible();
  const lectura = useMemo(() => leerMonto(montoTexto), [montoTexto]);
  const montoNum = montoParaVistaPrevia(lectura);
  const monedasDistintas = tipo === 'transferencia' && !!bancaActual && !!bancaDestino && bancaActual.moneda !== bancaDestino.moneda;
  const destino = useMontoDestino(monedasDistintas, bancaActual?.moneda ?? '', montoNum);
  const oferta = { disponible: comision.disponible, tipo, moneda: bancaActual?.moneda ?? '', mesaActiva: mesa.activa };
  const comisionOfrecida = ofrecerComision(oferta);
  const bloqueoComision = bloqueoPorComision({ estado: comision.estado, tipo, moneda: oferta.moneda, mesaActiva: mesa.activa });
  const planComision = planDeComision({
    ofrecida: comisionOfrecida, tipo, moneda: oferta.moneda, monto: montoNum, opcion: opcionComision, saldo: bancaActual?.saldo ?? 0,
  });
  const comisionAuto = planComisionAuto({ tipo, regla: bancaActual?.comisionAuto, monto: montoNum, mesaActiva: mesa.activa });
  return {
    mesa, comision, lectura, montoNum, monedasDistintas, destino, comisionOfrecida, bloqueoComision, planComision, comisionAuto,
    avisoMesaSinComision: mostrarAvisoMesaSinComision(oferta),
  };
}

/**
 * Estado y envío del modal "+". TOCA DINERO: el cálculo del monto, la moneda, el monto destino, la comisión y el cuerpo
 * del envío son los de siempre (ver movimiento-logica.ts y enviar-movimiento.ts); los reintentos los gobierna la máquina
 * de intentos (intentos-logica.ts): UN solo UUID por apertura, que no rota si hay un envío en duda.
 */
export function useFormularioMovimiento({ bancas: todas, tasasUsd, bancaInicialId, tipoInicial, onCreado, onClose }: ParamsFormulario) {
  // Solo cuentas donde se puede registrar y NO archivadas (quien abre el modal puede pasar la lista completa con "Ver archivadas").
  const bancas = useMemo(() => bancasEditables(todas).filter(b => !b.archivada), [todas]);
  const { usuario } = useAuth();
  const toast = useToast();
  const prefs = useWalletPrefsOpcional();
  const [tipo, setTipo] = useState<TipoMovimiento>(() => tipoDeInicial(tipoInicial));
  const [bancaId, setBancaId] = useState(() => cuentaInicial({ bancas, bancaInicialId, ultimaUsadaId: leerUltimaCuenta(usuario?.id) }));
  const [bancaDestinoId, setBancaDestinoId] = useState('');
  const [montoTexto, setMontoTexto] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [referencia, setReferencia] = useState('');
  const [fecha, setFecha] = useState(hoyNegocio());
  const [vista, setVista] = useState<VistaModal>('calculadora');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Sin valor por defecto: en una salida desde una cuenta en Bs hay que elegir Sí o No.
  const [opcionComision, setOpcionComision] = useState<OpcionComision>('');
  const envio = useIntentoEnvio(usuario?.id);
  const atribucion = useAtribucion();
  const imagenes = useComprobantes(setError);
  const persona = usePersonaMovimiento();
  const categoria = useCategoriaMovimiento(tipo, usuario?.id);

  const bancaActual = bancas.find(b => b.id === bancaId);
  const bancaDestino = bancas.find(b => b.id === bancaDestinoId);
  const c = useCalculos(tipo, bancaActual, bancaDestino, montoTexto, opcionComision);
  const ocultarSaldoDe = useCallback<(id: string) => boolean>(() => prefs.ocultarCantidades, [prefs]);
  // Congelado: tras un envío en duda, o mientras haya un aviso de un envío anterior sin revisar.
  const bloqueado = envio.intento.bloqueado || envio.dudaPrevia !== null;

  const cambiarTipo = (nuevo: TipoMovimiento) => {
    setTipo(nuevo);
    atribucion.setEntidadId('');
    setBancaDestinoId('');
    c.destino.reiniciar();
    setOpcionComision('');
    categoria.reiniciar();
    c.mesa.reiniciar();
    setError(null);
  };

  const elegirCuenta = (id: string) => {
    if (bancas.find(b => b.id === id)?.moneda !== bancaActual?.moneda) c.destino.reiniciar();
    setBancaId(id);
    if (bancaDestinoId === id) setBancaDestinoId('');
    setOpcionComision('');
    setError(null);
  };

  const elegirDestino = (id: string) => { setBancaDestinoId(id); c.destino.reiniciar(); setError(null); };

  const mostrarProblema = (p: ErrorFormulario) => {
    if (p.campo === 'categoria') categoria.setError(p.mensaje); else setError(p.mensaje);
    setVista(vistaDelProblema(p));
  };

  const problema = (): ErrorFormulario | null => primerProblema({
    lectura: c.lectura, categoriasCargando: categoria.cargando, fecha, usuarioId: usuario?.id,
    validacion: {
      tipo, banca: bancaActual, monto: c.montoNum, bloqueoComision: c.bloqueoComision, planComision: c.planComision,
      categoriaFalta: categoria.tipoCat && !categoria.actual ? MENSAJE_FALTA_CATEGORIA : null,
      destino: bancaDestino, monedasDistintas: c.monedasDistintas, montoDestino: c.destino.numero, mesa: { activa: c.mesa.activa, form: c.mesa.form },
      comisionAutomatica: c.comisionAuto, ocultarSaldo: !!bancaActual && ocultarSaldoDe(bancaActual.id),
    },
  });

  /** Lo que se enviaría ahora (sin fotos). En duda NO se usa: se reenvía el cuerpo congelado del primer intento. */
  const armarCuerpo = (bancaOrigen: Banca, monto: number): CuerpoEnvio => ({
    mesa: { activa: c.mesa.activa, form: c.mesa.form },
    monedaDestino: bancaDestino?.moneda ?? bancaOrigen.moneda,
    datos: {
      tipo, bancaId, bancaDestinoId, monto, montoDestino: c.monedasDistintas ? c.destino.numero : null,
      moneda: bancaOrigen.moneda, descripcion, referencia, fecha, registradoPor: usuario?.id ?? '', entidadId: atribucion.entidadId,
      categoriaId: categoria.mostrar ? categoria.actual?.id ?? null : null,
      llevaComision: c.comisionOfrecida ? llevaDeOpcion(opcionComision) === true : undefined,
      clientRequestId: envio.intento.id,
    },
  });

  const resumen = `${tipo === 'egreso' ? 'Gasto' : tipo === 'ingreso' ? 'Ingreso' : 'Transferencia'} de ${resumenMonto(tipo, bancaActual?.moneda ?? 'USD', c.montoNum, n => formatearNumero(n, 2)).replace(/^[−+] /, '')}`;

  /** Fallo: la máquina decide si el id rota o si queda en duda; aquí solo se muestra el motivo. */
  const alFallar = (r: Extract<ResultadoEnvio, { ok: false }>, cuerpo: CuerpoEnvio) => {
    const estado = envio.fallo(r, resumen, cuerpo);
    // En duda el aviso ámbar explica lo principal; si el reintento falló por otra razón (401, 429…) se muestra además.
    setError(r.desconocido && estado.enDuda ? null : r.error);
  };

  /** Envía sin lanzar nunca: una excepción aquí se trata como resultado desconocido (pudo salir). */
  const enviar = async (cuerpo: CuerpoEnvio, urlsPrevias: string[] | null): Promise<ResultadoEnvio> => {
    try {
      return await enviarMovimiento({ ...cuerpo, comprobantes: imagenes.comprobantes, urlsPrevias });
    } catch {
      return { ok: false, error: MENSAJE_ERROR_INESPERADO, desconocido: true };
    }
  };

  /** Efectos de un éxito YA confirmado: ninguno puede cambiar el estado de la máquina ni reclasificar el envío. */
  /** La persona se asigna DESPUÉS de guardar, sin esperar y sin tocar el movimiento: si falla, solo se avisa. */
  const etiquetar = (movimientoId: string | undefined) => {
    void asignarTrasGuardar(movimientoId, persona.eleccion, asignarEntidades)
      .then(r => { if (r === 'fallo') toast.advertencia(MENSAJE_ETIQUETA_FALLIDA); });
  };

  const alTenerExito = (advertencia: string | undefined, movimientoId: string | undefined) => ejecutarSinFallar([
    () => recordarUltimaCuenta(usuario?.id, bancaId),
    () => categoria.recordar(),
    () => toast.exito(MENSAJE_EXITO),
    () => { if (advertencia) toast.advertencia(advertencia); },
    () => etiquetar(movimientoId),
    () => onCreado(),
  ]);

  const guardar = async () => {
    setError(null);
    categoria.setError(null);
    // En duda el formulario está congelado y ya se validó antes del primer envío: se reintenta lo MISMO sin revalidar
    // (el saldo pudo cambiar justamente porque el primer intento sí se guardó).
    if (!envio.intento.enDuda) {
      const p = problema();
      if (p) { mostrarProblema(p); return; }
    }
    // Un aviso de un envío anterior en duda sin revisar: primero hay que confirmarlo.
    if (envio.dudaPrevia) { setError('Revisa Registros y pulsa «Ya revisé, continuar» antes de crear otro movimiento.'); return; }
    // primerProblema garantiza sesión, tipo, cuenta y monto resueltos.
    if (!bancaActual || c.lectura.estado !== 'ok' || !usuario?.id || !envio.iniciar(resumen)) return;
    setGuardando(true);
    const previo = envio.estadoActual();
    const cuerpo = cuerpoParaEnviar(previo, armarCuerpo(bancaActual, c.lectura.numero));
    const r = await enviar(cuerpo, previo.urls);
    setGuardando(false);
    if (!r.ok) { alFallar(r, cuerpo); return; }
    envio.exito();
    alTenerExito(r.advertencia, r.movimientoId);
  };

  /** Cerrar: con un envío en duda hay que confirmar. Devuelve true si cierra de inmediato. */
  const descartarEnDuda = () => {
    envio.descartar();
    toast.mostrar('El envío quedó en duda: puede haberse registrado. Revisa Registros antes de intentar de nuevo.', 'warning', DURACION_AVISO_DUDA_MS);
    onClose();
  };

  const indiceCuenta = bancas.findIndex(b => b.id === bancaId);

  return {
    bancas, bancaActual, bancaDestino, bancasDestino: bancas.filter(b => b.id !== bancaId),
    colorCuenta: bancaActual ? colorDeBanca(bancaActual, indiceCuenta) : null, tipoCat: tipoCategoriaDe(tipo),
    usuarioId: usuario?.id, tipo, cambiarTipo, vista, setVista, guardando, error, guardar, tasasUsd, bloqueado,
    enDuda: envio.intento.enDuda, avisoReintento: envio.intento.enDuda ? AVISO_RESULTADO_DESCONOCIDO : null,
    textoDudaPrevia: envio.textoDudaPrevia, confirmarRevisado: envio.confirmarRevisado,
    descartarEnDuda, liberarDuda: envio.liberarDuda, textoConfirmarDescarte: TEXTO_CONFIRMAR_DESCARTE, textoConfirmarLiberar: TEXTO_CONFIRMAR_LIBERAR,
    montoTexto, setMontoTexto, elegirCuenta, elegirDestino, bancaId, bancaDestinoId, ocultarSaldoDe,
    descripcion, setDescripcion, referencia, setReferencia, fecha, setFecha, opcionComision, setOpcionComision,
    ...c, atribucion, imagenes, categoria, persona,
  };
}

export type FormularioMovimiento = ReturnType<typeof useFormularioMovimiento>;
