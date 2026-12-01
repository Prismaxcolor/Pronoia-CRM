const entrada = typeof window === 'undefined' ? null : window.location.pathname.match(
  /^\/galpones\/(?:(alcoven)\/)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?=\/|$)/i,
);

export const operacionGalpon = entrada ? { id: entrada[2].toLowerCase(), base: entrada[0], alcoven: entrada[1] === 'alcoven' } : null;
export const esGalpon = Boolean(operacionGalpon || import.meta.env?.VITE_GALPON_INSTANCIA);
export const baseApiGalpon = operacionGalpon ? `/api/galpones-compartidos/${operacionGalpon.id}` : null;
export const nombreOperacion = operacionGalpon?.alcoven ? 'ALCOVEN' : 'Pronoia';

export function claveOperacion(clave: string, id = operacionGalpon?.id): string {
  return id ? `galpon:${id}:${clave}` : clave;
}

function almacenamiento(tipo: 'localStorage' | 'sessionStorage'): Storage {
  const origen = () => globalThis[tipo];
  const prefijo = claveOperacion('');
  const claves = () => {
    const guardado = origen();
    return Array.from({ length: guardado.length }, (_, i) => guardado.key(i))
      .filter((clave): clave is string => clave !== null && (prefijo ? clave.startsWith(prefijo) : !clave.startsWith('galpon:')));
  };
  return {
    get length() { return claves().length; },
    key(i: number) { return claves()[i]?.slice(prefijo.length) ?? null; },
    getItem(clave: string) { return origen().getItem(prefijo + clave); },
    setItem(clave: string, valor: string) { origen().setItem(prefijo + clave, valor); },
    removeItem(clave: string) { origen().removeItem(prefijo + clave); },
    clear() {
      for (const clave of claves()) origen().removeItem(clave);
    },
  };
}

export const localOperacion = almacenamiento('localStorage');
export const sesionOperacion = almacenamiento('sessionStorage');

export function rutaGalpon(id: string, nombre: string): string {
  return `/galpones/${nombre.trim().toUpperCase() === 'ALCOVEN' ? 'alcoven/' : ''}${id}`;
}
