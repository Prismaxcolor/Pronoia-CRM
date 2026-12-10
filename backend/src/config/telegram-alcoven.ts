import { ENV } from './env.js';

export function gruposTelegramDeGalpon(galponId: string) {
  const cajas = ENV.TELEGRAM_ALCOVEN_CAJAS_CHAT_ID;
  const operaciones = ENV.TELEGRAM_ALCOVEN_REPORTES_CHAT_ID;
  if (
    !ENV.N8N_WEBHOOK_ENVIAR_CONTENIDO || !ENV.TELEGRAM_ALCOVEN_GALPON_ID ||
    galponId.toLowerCase() !== ENV.TELEGRAM_ALCOVEN_GALPON_ID ||
    !/^-[1-9]\d{5,15}$/.test(cajas) || !/^-[1-9]\d{5,15}$/.test(operaciones) ||
    cajas === operaciones
  ) return null;
  return { cajas, operaciones };
}
