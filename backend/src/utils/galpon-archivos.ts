import type { Request, Response, NextFunction } from 'express';
import { instanciaGalpon } from '../config/galpones.js';

const COOKIE = '__Secure-pronoia-galpon-archivos';
const PATH = '/api/uploads/privado';
const OPCIONES = { httpOnly: true, secure: true, sameSite: 'strict' as const, path: PATH };
export const NOMBRE_ARCHIVO_GALPON = /^[0-9a-f-]{36}\.(jpe?g|png|webp)$/i;

export function darAccesoArchivosGalpon(res: Response, token: string) {
  if (instanciaGalpon) res.cookie(COOKIE, token, OPCIONES);
}

export function quitarAccesoArchivosGalpon(res: Response) {
  if (instanciaGalpon) res.clearCookie(COOKIE, OPCIONES);
}

export function leerAccesoArchivosGalpon(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE];
  if (typeof token === 'string') req.headers.authorization = `Bearer ${token}`;
  next();
}

export function urlArchivoGalpon(bucket: string, nombre: string): string | null {
  return instanciaGalpon ? `${instanciaGalpon.web}${PATH}/${bucket}/${nombre}` : null;
}
