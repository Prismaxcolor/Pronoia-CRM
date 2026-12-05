import { z } from 'zod';

const origenHttps = z.string().url().refine(value => {
  const url = new URL(value);
  return url.protocol === 'https:' && url.origin === value;
}, 'Se requiere un origen HTTPS sin ruta.');

const destinoSchema = z.object({
  id: z.string().uuid(),
  web: origenHttps,
  api: origenHttps,
  clave: z.string().min(43),
});

export type DestinoGalpon = z.infer<typeof destinoSchema>;

export function leerDestinosGalpones(raw: string, origenesPrincipales: string[]): DestinoGalpon[] {
  let valor: unknown;
  try { valor = JSON.parse(raw); } catch { throw new Error('GALPONES_DESTINOS no contiene JSON válido.'); }
  const destinos = z.array(destinoSchema).parse(valor);
  const ids = new Set<string>();
  const origenes = new Set(origenesPrincipales);
  const claves = new Set<string>();
  for (const { id, web, api, clave } of destinos) {
    if (web !== api || ids.has(id) || origenes.has(web) || origenes.has(api) || claves.has(clave)) {
      throw new Error('Cada galpón requiere destino, orígenes y clave propios.');
    }
    ids.add(id);
    origenes.add(web);
    origenes.add(api);
    claves.add(clave);
  }
  return destinos;
}

const id = process.env.GALPON_INSTANCIA_ID;
const clave = process.env.GALPON_INSTANCIA_CLAVE;
const duenioId = process.env.GALPONES_DUENIO_ID;
const destinos = process.env.GALPONES_DESTINOS;

if ((id || clave) && (duenioId || destinos)) throw new Error('Configuración de galpones incompatible.');

export const instanciaGalpon = id || clave
  ? z.object({ id: z.string().uuid(), clave: z.string().min(43), web: origenHttps })
    .parse({ id, clave, web: process.env.GALPON_WEB_ORIGEN })
  : null;

export const gestionGalpones = duenioId && destinos
  ? {
    duenioId: z.string().uuid().parse(duenioId),
    destinos: leerDestinosGalpones(destinos, (process.env.CORS_ORIGINS ?? '').split(',').map(origen => origen.trim())),
  }
  : null;
