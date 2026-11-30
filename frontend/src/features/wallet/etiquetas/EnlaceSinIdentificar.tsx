import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { UserRoundSearch } from 'lucide-react';
import { esFalloEtiquetas, obtenerCola } from '../../../services/entidades-wallet-service';
import { contarAntiguos, textoPendientes } from './bandeja-logica';

export const RUTA_SIN_IDENTIFICAR = '/wallet/sin-identificar';
/** Tarjetas que se leen para saber si alguna lleva más de 24 h esperando. */
const MUESTRA_ANTIGUOS = 50;

interface Resumen { total: number; antiguos: number }

/**
 * Enlace discreto a la bandeja «Sin identificar» con su contador. No se muestra si no hay pendientes o si las etiquetas no
 * están disponibles. Pasa a aviso (no bloqueante) cuando hay pendientes de más de 24 h. Nunca impide registrar nada.
 */
function EnlaceSinIdentificar({ version }: { version?: unknown }) {
  const [resumen, setResumen] = useState<Resumen | null>(null);
  useEffect(() => {
    let vigente = true;
    obtenerCola({ limite: MUESTRA_ANTIGUOS }).then(r => {
      if (!vigente) return;
      setResumen(esFalloEtiquetas(r) ? null : { total: r.total, antiguos: contarAntiguos(r.items, Date.now()) });
    });
    return () => { vigente = false; };
  }, [version]);
  if (!resumen || resumen.total === 0) return null;
  const aviso = resumen.antiguos > 0;
  return (
    <p className={`mb-3 flex flex-wrap items-center gap-2 text-sm ${aviso ? 'rounded-xl border border-w-borde bg-w-grupo px-3 py-2 text-w-texto' : 'text-w-texto2'}`}>
      <UserRoundSearch size={16} aria-hidden="true" className="shrink-0" />
      <span>{textoPendientes(resumen.total)}{aviso ? ' (algunos llevan más de un día)' : ''}.</span>
      <Link to={RUTA_SIN_IDENTIFICAR} className="min-h-[44px] content-center font-medium text-w-acento underline focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento">
        Identificar ahora
      </Link>
    </p>
  );
}

export default EnlaceSinIdentificar;
