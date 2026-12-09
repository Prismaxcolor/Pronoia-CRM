/** Los galpones sirven aplicación y API desde el mismo origen, también para los adjuntos privados. */
const ubicacion = typeof window === 'undefined' ? undefined : window.location;

export const API_URL = ubicacion && (import.meta.env.VITE_GALPON_INSTANCIA
  || ubicacion.hostname === 'pronoia-temporal.xgwlbt.easypanel.host')
  ? ubicacion.origin
  : import.meta.env.VITE_API_URL ?? 'http://localhost:3000';
