// Espejo de shared/edicion-reciente.ts. La API de Vercel se empaqueta desde backend/.
const VENTANA_EDICION_MS = 5 * 60 * 1000;

export function finDeEdicionReciente(
  autorId: string | null | undefined,
  registradoEn: string | null | undefined,
  usuarioId: string | undefined,
  ahora = Date.now(),
): number | null {
  if (!usuarioId || autorId !== usuarioId || !registradoEn) return null;
  const inicio = Date.parse(registradoEn);
  const fin = inicio + VENTANA_EDICION_MS;
  return inicio <= ahora && ahora < fin ? fin : null;
}
