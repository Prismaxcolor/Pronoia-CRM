import { ENV } from '../config/env.js';
import { contextoGalponActual } from '../config/contexto-galpon.js';
import { gruposTelegramDeGalpon } from '../config/telegram-alcoven.js';
import { logger } from '../utils/logger.js';
import { enviarAvisoN8n } from './n8n-aviso.js';
import { htmlATextoPlano } from './grupo-dinero.js';
import { listarTomasFisicas, obtenerTomaFisica, resumenTomaFisica, type TomaFisicaPublica } from './toma-fisica-service.js';
import {
  armarMensajesReporte,
  enviarMensajesEnOrden,
  type OpcionesEnvioReporte,
  type ResultadoEnvioReporte,
  type TomaReporte,
} from '../utils/toma-fisica-reporte.js';

/**
 * Reporte detallado por Telegram (grupo de operaciones, mismo webhook que los avisos de eventos) de las
 * tomas físicas de inventario: por cada toma, los lotes o productos a inventariar con lo esperado.
 *
 * Hoy solo lo dispara una persona desde la pantalla de la toma. Para programarlo (p. ej. un aviso diario de
 * las tomas abiertas) basta llamar a `enviarReporteTomasFisicas({ tipo: 'abiertas' })` desde un cron: no hay
 * ninguno activo.
 */

const WEBHOOK_TIMEOUT_MS = 10_000;

export type AlcanceReporte = { tipo: 'toma'; tomaId: string } | { tipo: 'abiertas' };

export interface ResultadoReporteTomas extends ResultadoEnvioReporte {
  /** Por qué no salió: webhook apagado, toma inexistente o falla de entrega. Ausente si todo salió. */
  motivo?: 'no_configurado' | 'toma_no_encontrada' | 'fallo_envio';
  tomas: number;
}

const sinEnvio = (motivo: NonNullable<ResultadoReporteTomas['motivo']>): ResultadoReporteTomas =>
  ({ ok: false, enviados: 0, total: 0, tomas: 0, motivo });

function destinoConfigurado(): boolean {
  const galpon = contextoGalponActual();
  return Boolean(ENV.GRUPO_NOTIFICACIONES_ACTIVAS && (galpon ? gruposTelegramDeGalpon(galpon.id) : ENV.N8N_WEBHOOK_GRUPO));
}

/** Un mensaje al grupo de operaciones. true si n8n lo aceptó. No se encola: un reporte tardío duplicaría el reintento manual. */
async function enviarAlGrupo(texto: string): Promise<boolean> {
  const galpon = contextoGalponActual();
  if (galpon) {
    const grupos = gruposTelegramDeGalpon(galpon.id);
    if (!grupos) return false;
    const resultado = await enviarAvisoN8n({
      destino: 'contenido',
      evento: 'alcoven_notify',
      cuerpo: {
        tipoDocumento: 'aviso', entidadTipo: 'alcoven', chatId: grupos.operaciones, nombreEntidad: 'ALCOVEN',
        accion: 'mensaje', mensaje: htmlATextoPlano(texto),
      },
      encolar: false,
      opciones: { timeoutMs: WEBHOOK_TIMEOUT_MS },
    });
    return resultado.ok;
  }
  const resultado = await enviarAvisoN8n({
    destino: 'grupo',
    evento: 'grupo_notify',
    contexto: { clave: 'toma_fisica.reporte' },
    cuerpo: { texto, parseMode: 'HTML', evento: 'toma_fisica.reporte' },
    encolar: false,
    opciones: { timeoutMs: WEBHOOK_TIMEOUT_MS },
  });
  return resultado.ok;
}

async function aTomaReporte(toma: TomaFisicaPublica): Promise<TomaReporte> {
  const lineas = await resumenTomaFisica(toma.id);
  return {
    codigo: toma.codigo,
    estado: toma.estado,
    almacenNombre: toma.almacenNombre,
    alcance: toma.alcance,
    categoriaNombres: toma.categoriaNombres,
    descripcion: toma.descripcion,
    abiertaPorNombre: toma.abiertaPorNombre ?? null,
    abiertaEn: toma.abiertaEn,
    lineas,
  };
}

async function tomasDelAlcance(alcance: AlcanceReporte): Promise<TomaFisicaPublica[] | null> {
  if (alcance.tipo === 'toma') {
    const toma = await obtenerTomaFisica(alcance.tomaId);
    return toma ? [toma] : null;
  }
  const abiertas = (await listarTomasFisicas()).filter(t => t.estado === 'abierta');
  // Se piden con el nombre de quien abrió (listarTomasFisicas no lo trae).
  const completas = await Promise.all(abiertas.map(t => obtenerTomaFisica(t.id)));
  return completas.filter((t): t is TomaFisicaPublica => t !== null);
}

const alcanceParaLog = (alcance: AlcanceReporte): string => (alcance.tipo === 'toma' ? alcance.tomaId : 'abiertas');

/**
 * Arma y envía el reporte. Nunca lanza: el resultado dice si salió completo para que la pantalla avise
 * (sin romper nada) cuando no llegó a Telegram. `userId` solo sirve para dejar rastro en el log de quién lo pidió.
 */
export async function enviarReporteTomasFisicas(
  alcance: AlcanceReporte,
  userId?: string,
  opciones?: OpcionesEnvioReporte,
): Promise<ResultadoReporteTomas> {
  const contexto = { userId, alcance: alcanceParaLog(alcance) };
  try {
    if (!destinoConfigurado()) return sinEnvio('no_configurado');
    const tomas = await tomasDelAlcance(alcance);
    if (!tomas) return sinEnvio('toma_no_encontrada');

    const datos = await Promise.all(tomas.map(aTomaReporte));
    const mensajes = armarMensajesReporte(datos, ENV.GRUPO_ZONA_HORARIA);
    const resultado = await enviarMensajesEnOrden(mensajes, enviarAlGrupo, opciones);
    const traza = { evento: 'toma_fisica_reporte_telegram', ...contexto, tomas: tomas.length, enviados: resultado.enviados, total: resultado.total, corte: resultado.corte };
    if (resultado.ok) {
      logger.info(traza);
      return { ...resultado, tomas: tomas.length };
    }
    logger.warn(traza);
    return { ...resultado, tomas: tomas.length, motivo: 'fallo_envio' };
  } catch (err) {
    logger.error({ evento: 'toma_fisica_reporte_telegram_error', ...contexto, mensaje: err instanceof Error ? err.message : String(err) });
    return sinEnvio('fallo_envio');
  }
}
