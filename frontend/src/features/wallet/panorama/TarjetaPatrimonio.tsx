import { MONTO_OCULTO, formatearMonto } from '../wallet-grupos';
import type { EstadoFuente, ResumenPatrimonio, TerminoPatrimonio } from './panorama-patrimonio';

const MOTIVO: Record<Exclude<EstadoFuente, 'listo'>, string> = {
  cargando: 'Calculando…',
  sinPermiso: 'No disponible: sin permiso',
  error: 'No disponible: no se pudo cargar',
  sinDatos: 'No disponible: sin datos suficientes',
};

function FilaTermino({ t, ocultar }: { t: TerminoPatrimonio; ocultar: boolean }) {
  const signo = t.clave === 'porPagar' ? '− ' : '';
  return (
    <li className="py-2 text-sm">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-w-texto">{t.etiqueta}</span>
        <span className={`shrink-0 font-medium tabular-nums ${t.valorUsd === null ? 'text-w-texto2' : 'text-w-texto'}`}>
          {t.valorUsd === null ? MOTIVO[t.estado === 'listo' ? 'error' : t.estado] : `${signo}${ocultar ? MONTO_OCULTO : formatearMonto(t.valorUsd, 'USD')}`}
        </span>
      </div>
      <p className="text-xs text-w-texto2">Fuente: {t.fuente}</p>
      {[...t.avisos, ...t.notas].map(a => <p key={a} className="text-xs text-w-texto2">{a}</p>)}
    </li>
  );
}

/** Resumen de patrimonio: cada término con su fuente. Si algo falta, el total se rotula PARCIAL y se nombra lo que no entra. */
export default function TarjetaPatrimonio({ resumen, ocultar }: { resumen: ResumenPatrimonio; ocultar: boolean }) {
  const titulo = resumen.completo ? 'Resumen de patrimonio' : 'Patrimonio parcial';
  const total = resumen.cargando ? 'Calculando…' : resumen.sinPermiso ? 'No disponible' : resumen.totalUsd === null ? 'No disponible' : ocultar ? MONTO_OCULTO : formatearMonto(resumen.totalUsd, 'USD');
  return (
    <section aria-label={titulo} className="mb-8 rounded-2xl bg-w-tarjeta p-4">
      <h2 className="text-lg font-semibold text-w-texto">{titulo}</h2>
      <p className="mb-2 text-xs text-w-texto2">Cajas + por cobrar − por pagar + mesa de cambio + inversiones + inventario a costo. Es una foto de hoy en USD, no el flujo de caja.</p>
      <p className="text-3xl font-bold tabular-nums text-w-texto" aria-live="polite">{total}</p>
      {resumen.sinPermiso && (
        <p role="note" className="mt-1 rounded-lg bg-w-grupo px-3 py-2 text-xs text-w-texto2">
          No se muestra un total porque tu usuario no puede ver todas las fuentes {resumen.noIncluidos.length > 0 ? `(${resumen.noIncluidos.join(', ')})` : '(clientes o proveedores)'}. Se muestran solo las líneas a las que tienes acceso.
        </p>
      )}
      {!resumen.sinPermiso && !resumen.completo && !resumen.cargando && (
        <p role="note" className="mt-1 rounded-lg bg-w-grupo px-3 py-2 text-xs text-w-texto2">
          {resumen.noIncluidos.length > 0
            ? `No incluye: ${resumen.noIncluidos.join(', ')}. `
            : ''}
          El total es parcial: revisa los avisos de cada línea antes de tomarlo como el total de la empresa.
        </p>
      )}
      <ul className="mt-3 divide-y divide-w-borde border-t border-w-borde" aria-label="Detalle del patrimonio">
        {resumen.terminos.map(t => <FilaTermino key={t.clave} t={t} ocultar={ocultar} />)}
      </ul>
    </section>
  );
}
