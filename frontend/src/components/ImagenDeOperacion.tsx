import { useEffect, useState, type ComponentPropsWithoutRef } from 'react';
import { API_URL } from '../lib/api-url';
import { baseApiGalpon } from '../lib/operacion-galpon';
import { getToken } from '../services/api-client';

export default function ImagenDeOperacion({ src, ...props }: ComponentPropsWithoutRef<'img'>) {
  const privada = Boolean(baseApiGalpon && src?.startsWith('/api/galpones-compartidos/'));
  const [archivo, setArchivo] = useState<{ ruta: string; url: string }>();
  useEffect(() => {
    if (!privada || !src || !['comprobantes', 'packing-fotos'].some(tipo => src.startsWith(`${baseApiGalpon}/${tipo}/`))) return;
    const token = getToken();
    if (!token) return;
    const control = new AbortController();
    let url: string | undefined;
    void fetch(API_URL + src, {
      headers: { Authorization: `Bearer ${token}` }, signal: control.signal, cache: 'no-store',
    }).then(async respuesta => {
      if (!respuesta.ok) return;
      const contenido = await respuesta.blob();
      if (control.signal.aborted) return;
      url = URL.createObjectURL(contenido);
      setArchivo({ ruta: src, url });
    }).catch(() => undefined);
    return () => {
      control.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [privada, src]);

  return <img {...props} src={privada ? (archivo?.ruta === src ? archivo?.url : undefined) : src} />;
}
