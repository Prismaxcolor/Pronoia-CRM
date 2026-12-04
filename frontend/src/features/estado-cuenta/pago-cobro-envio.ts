import { registrarPagoMultiple, type BancaPago, type ItemPagoMultiple } from '../../services/pago-service';
import { registrarCobroMultiple, type ResultadoCobroMultiple } from '../../services/cobro-service';
import { subirComprobantePago } from '../../services/storage-service';
import { subirFotosLocal, type FotoLocal } from '../../lib/foto-picker';
import { huellaDe } from '../../lib/intento-envio';
import { mensajeAmigable } from '../../lib/mensaje-error';
import { categoriaPagoParaEnviar, categoriaParaEnviar } from './categoria-cobro';
import type { CategoriaWallet } from '@shared/types/index.js';
import { conComprobantesDeBanca, subirComprobantesPorBanca, type FotosPorBanca } from './pago-cobro-comprobantes';

const ERROR_COMPROBANTES = 'No se pudo subir uno de los comprobantes. Probá de nuevo o registrá el pago sin ellos.';

/** Datos del formulario ya validados, listos para enviar. */
export interface DatosEnvioPagoCobro {
  esProveedor: boolean;
  entidadId: string;
  bancas: BancaPago[];
  items: ItemPagoMultiple[];
  soloFacturas?: boolean;
  esCrucePuro: boolean;
  hayDinero: boolean;
  totalEditadoNum: number;
  /** Descripción escrita o, si está vacía, la sugerida. */
  descripcion: string;
  fecha: string;
  comprobantes: FotoLocal[];
  /** Comprobantes propios de cada banca (bancaId -> fotos); opcional, sin ellos vale solo el general. */
  comprobantesBanca?: FotosPorBanca;
  categoriaOpciones: CategoriaWallet[];
  categoriaCobroId: string | null;
}

/** Identifica una foto sin depender de la URL a la que se suba (que cambia en cada reintento). */
function huellaFoto(f: FotoLocal): string {
  return f.tipo === 'existente' ? f.url : `${f.file.name}:${f.file.size}:${f.file.lastModified}`;
}

/** Huella de lo que se va a registrar: la misma en un reintento, distinta si el usuario cambia algo (ver intento-envio). */
export function huellaPagoCobro(d: DatosEnvioPagoCobro): string {
  return huellaDe({
    esProveedor: d.esProveedor, entidadId: d.entidadId, bancas: d.bancas, items: d.items, esCrucePuro: d.esCrucePuro,
    soloFacturas: d.soloFacturas,
    total: d.esCrucePuro ? 0 : d.totalEditadoNum, descripcion: d.descripcion, fecha: d.fecha,
    categoria: d.esProveedor
      ? categoriaPagoParaEnviar(d.categoriaOpciones, d.categoriaCobroId, d.esCrucePuro)
      : categoriaParaEnviar(d.categoriaOpciones, d.categoriaCobroId, d.hayDinero),
    comprobantes: d.comprobantes.map(huellaFoto),
    comprobantesBanca: Object.entries(d.comprobantesBanca ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([id, fotos]) => [id, fotos.map(huellaFoto)]),
  });
}

interface ComprobantesSubidos {
  generales: string[];
  porBanca: Record<string, string[]>;
}

async function subirComprobantes(d: DatosEnvioPagoCobro): Promise<ComprobantesSubidos | null> {
  // Un cruce puro no mueve dinero: no hay movimiento al que colgar comprobantes.
  if (d.esCrucePuro) return { generales: [], porBanca: {} };
  try {
    const [generales, porBanca] = await Promise.all([
      subirFotosLocal(d.comprobantes, subirComprobantePago),
      subirComprobantesPorBanca(d.comprobantesBanca ?? {}),
    ]);
    return generales && porBanca ? { generales, porBanca } : null;
  } catch {
    return null;
  }
}

/** Sube los comprobantes y registra el pago o el cobro con la clave de idempotencia dada. Nunca lanza. */
export async function enviarPagoCobro(d: DatosEnvioPagoCobro, clientRequestId: string): Promise<{ error: string } | { resultado: ResultadoCobroMultiple }> {
  const subidos = await subirComprobantes(d);
  if (!subidos) return { error: ERROR_COMPROBANTES };
  const comprobantes = subidos.generales;
  const comunes = {
    bancas: conComprobantesDeBanca(d.bancas, subidos.porBanca), montoUsd: d.esCrucePuro ? 0 : d.totalEditadoNum, descripcion: d.descripcion || null,
    fecha: d.fecha, items: d.items, soloFacturas: d.soloFacturas, comprobantes, clientRequestId,
  };
  try {
    if (!d.esProveedor) {
      const r = await registrarCobroMultiple({
        clienteId: d.entidadId, ...comunes, categoriaId: categoriaParaEnviar(d.categoriaOpciones, d.categoriaCobroId, d.hayDinero),
      });
      return 'error' in r ? r : { resultado: r };
    }
    const r = await registrarPagoMultiple({
      proveedorId: d.entidadId, ...comunes, categoriaId: categoriaPagoParaEnviar(d.categoriaOpciones, d.categoriaCobroId, d.esCrucePuro),
    });
    if ('error' in r) return r;
    return {
      resultado: {
        movimientoPrincipalId: r.movimientoPrincipalId, movimientoIds: r.movimientoIds, grupoId: r.grupoId,
        numeroCobro: r.numeroPago, numeroAnticipo: r.numeroAdelanto, numeroCruce: r.numeroCruce, advertencia: r.advertencia,
      },
    };
  } catch (err) {
    return { error: mensajeAmigable(err, { porDefecto: 'No se pudo registrar. Intenta de nuevo.' }) };
  }
}
