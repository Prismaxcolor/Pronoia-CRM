/** Los galpones sirven aplicación y API desde el mismo origen, también para los adjuntos privados. */
export const API_URL = import.meta.env.VITE_GALPON_INSTANCIA
  || window.location.hostname === 'pronoia-temporal.xgwlbt.easypanel.host'
  ? window.location.origin
  : import.meta.env.VITE_API_URL ?? 'http://localhost:3000';
