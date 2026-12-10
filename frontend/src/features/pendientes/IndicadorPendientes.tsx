import { Link } from 'react-router-dom';
import { CloudUpload, AlertTriangle } from 'lucide-react';
import { useEffect } from 'react';
import { EVENTO_OPERACION_ENVIADA, TIPOS_PESAJE, useCola } from '../../lib/offline/cola';
import { TIPO_F4 } from '../../lib/offline/f4/tipos-f4';
import { useToast } from '../../hooks/use-toast-context';

const TIPOS_COMPLETAR_TRANSFORMACION: readonly string[] = [
  TIPO_F4.transformacionFerrosoCompletar, TIPO_F4.transformacionPcbCompletar, TIPO_F4.transformacionMixtaCompletar,
];

/** Al enviarse desde la cola una finalización de transformación, muestra la advertencia del servidor
 *  (p. ej. desglose de taras no guardado), que en línea ya muestra el modal. */
function useAvisoDeOperacionEnviada(): void {
  const toast = useToast();
  useEffect(() => {
    const alEnviar = (e: Event) => {
      const { op, respuesta } = (e as CustomEvent<{
        op?: { tipo?: string };
        respuesta?: { advertencia?: unknown; ticket?: { codigo?: unknown }; traslado?: { codigo?: unknown } };
      }>).detail ?? {};
      if (!op?.tipo) return;
      if (TIPOS_COMPLETAR_TRANSFORMACION.includes(op.tipo) && typeof respuesta?.advertencia === 'string' && respuesta.advertencia) {
        toast.advertencia(respuesta.advertencia);
      }
      if (TIPOS_PESAJE.some(tipo => tipo === op.tipo)) {
        const codigo = respuesta?.ticket?.codigo ?? respuesta?.traslado?.codigo;
        if (typeof codigo === 'string') toast.exito(`${codigo} sincronizado.`);
      }
    };
    window.addEventListener(EVENTO_OPERACION_ENVIADA, alEnviar);
    return () => window.removeEventListener(EVENTO_OPERACION_ENVIADA, alEnviar);
  }, [toast]);
}

/** Aviso permanente (solo si hay algo en la cola): "N pendientes de envío" y, si hay, rechazadas. */
function IndicadorPendientes() {
  const { pendientes, rechazadas, enviando, pausadaPorSesion } = useCola();
  useAvisoDeOperacionEnviada();
  if (pendientes.length === 0 && rechazadas.length === 0) return null;
  const hayRechazadas = rechazadas.length > 0;
  return (
    <Link
      to="/pendientes"
      role="status"
      className={`shrink-0 flex items-center gap-2 px-4 py-1.5 text-xs print:hidden ${hayRechazadas ? 'bg-red-100 text-red-900' : 'bg-sky-100 text-sky-900'}`}
    >
      {hayRechazadas ? <AlertTriangle className="w-3.5 h-3.5" /> : <CloudUpload className="w-3.5 h-3.5" />}
      <span>
        {pendientes.length > 0 && `${pendientes.length} pendiente${pendientes.length === 1 ? '' : 's'} de envío${enviando ? ' (enviando...)' : ''}`}
        {pendientes.length > 0 && hayRechazadas && ' · '}
        {hayRechazadas && `${rechazadas.length} rechazada${rechazadas.length === 1 ? '' : 's'}: requiere${rechazadas.length === 1 ? '' : 'n'} tu atención`}
        {pausadaPorSesion && ' · inicia sesión para enviar'}
      </span>
      <span className="ml-auto underline">Ver</span>
    </Link>
  );
}

export default IndicadorPendientes;
