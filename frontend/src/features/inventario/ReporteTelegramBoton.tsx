import { useState } from 'react';
import { Send } from 'lucide-react';
import { BotonAccion } from '../../components/ui';
import { useAuth } from '../../hooks/use-auth-context';
import { useToast } from '../../hooks/use-toast-context';
import { enviarReporteTelegramTomaFisica } from '../../services/toma-fisica-service';

interface Props {
  /** Sin id: reporte de todas las tomas abiertas. */
  tomaId?: string;
}

/**
 * Manda por Telegram el detalle de lo que hay que inventariar. Si no llega, avisa sin tocar la toma.
 * Solo se muestra con toma_fisica:crear, el mismo permiso que exige el servidor para enviar el reporte.
 */
function ReporteTelegramBoton({ tomaId }: Props) {
  const toast = useToast();
  const { tienePermiso } = useAuth();
  const [enviando, setEnviando] = useState(false);

  const enviar = async () => {
    setEnviando(true);
    const r = await enviarReporteTelegramTomaFisica(tomaId);
    setEnviando(false);
    if ('error' in r) {
      toast.advertencia(`El reporte NO llegó a Telegram. ${r.error}`);
      return;
    }
    toast.exito(r.mensajes > 1 ? `Reporte enviado a Telegram (${r.mensajes} mensajes).` : 'Reporte enviado a Telegram.');
  };

  if (!tienePermiso('toma_fisica', 'crear')) return null;

  return (
    <BotonAccion variante="secundario" soloEnLinea disabled={enviando} onClick={enviar} icono={<Send size={16} />}>
      {enviando ? 'Enviando…' : tomaId ? 'Enviar por Telegram' : 'Reporte abiertas por Telegram'}
    </BotonAccion>
  );
}

export default ReporteTelegramBoton;
