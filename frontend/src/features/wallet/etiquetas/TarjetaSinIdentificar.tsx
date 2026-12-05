import { useId, type KeyboardEvent } from 'react';
import type { CategoriaWallet } from '@shared/types/index.js';
import type { ItemColaSinIdentificar } from '@shared/types/entidades-wallet.js';
import { formatearMonto } from '../wallet-grupos';
import { enmascararSiOculto, textoLibreSegunPrivacidad } from '../registros/registros-privacidad';
import { agruparSugerencias, nivelDeProbabilidad, TEXTO_PROBABILIDAD } from './etiquetas-logica';
import { decisionDeTecla, escribiendoEnCampo, type DecisionTarjeta } from './bandeja-logica';

const BOTON = 'min-h-[44px] rounded-lg border px-3 py-2 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento disabled:opacity-50';
const BOTON_SUGERENCIA = `${BOTON} flex w-full items-start gap-3 border-w-borde bg-w-grupo text-left text-w-texto hover:border-w-acento`;
const BOTON_SECUNDARIO = `${BOTON} border-w-borde bg-w-tarjeta text-w-texto hover:bg-w-grupo`;

interface Props {
  item: ItemColaSinIdentificar;
  categoria: CategoriaWallet | undefined;
  nombreCuenta: string | undefined;
  ocultarCantidades: boolean;
  ocupada: boolean;
  /** Sin permiso de editar la tarjeta se ve pero no se decide. */
  puedeDecidir: boolean;
  error: string | undefined;
  onDecidir: (decision: DecisionTarjeta) => void;
  onBuscar: () => void;
}

/**
 * Una tarjeta de la bandeja: «¿De quién es este movimiento?» con las 3 sugerencias más probables (y por qué), buscador, «No aplica»
 * y «Omitir por ahora». Atajos con la tarjeta enfocada: 1 a 3 eligen la sugerencia y N marca «No aplica».
 */
function TarjetaSinIdentificar({ item, categoria, nombreCuenta, ocultarCantidades, ocupada, puedeDecidir, error, onDecidir, onBuscar }: Props) {
  const tituloId = useId();
  const m = item.movimiento;
  const { personas, sugiereNoAplica } = agruparSugerencias(item.sugerencias);
  const signo = m.tipo === 'egreso' ? -1 : m.tipo === 'ingreso' ? 1 : 0;
  const monto = enmascararSiOculto(formatearMonto(signo * Math.abs(m.monto), m.moneda), ocultarCantidades);
  const deshabilitada = ocupada || !puedeDecidir;

  const alTeclear = (e: KeyboardEvent<HTMLElement>) => {
    // Solo con el foco en la tarjeta misma (no en un botón ni en un campo), sin repetición por mantener la tecla pulsada.
    if (e.repeat || e.target !== e.currentTarget || deshabilitada) return;
    if (escribiendoEnCampo((e.target as HTMLElement).tagName, (e.target as HTMLElement).isContentEditable)) return;
    const d = decisionDeTecla(e.key, item.sugerencias, e.ctrlKey || e.altKey || e.metaKey);
    if (d) { e.preventDefault(); onDecidir(d); }
  };

  return (
    <li>
      <section
        aria-labelledby={tituloId} aria-busy={ocupada || undefined} tabIndex={0} onKeyDown={alTeclear}
        className="rounded-2xl border border-w-borde bg-w-tarjeta p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-w-texto2">{m.fecha.slice(0, 10)}{categoria ? ` · ${categoria.nombre}` : ''}{nombreCuenta ? ` · ${nombreCuenta}` : ''}</p>
            {m.descripcion
              ? <p className="mt-0.5 line-clamp-3 break-words text-sm italic text-w-texto">“{textoLibreSegunPrivacidad(m.descripcion, ocultarCantidades)}”</p>
              : <p className="mt-0.5 text-sm text-w-texto2">Sin nota</p>}
          </div>
          <span className={`whitespace-nowrap text-base font-bold tabular-nums ${signo < 0 ? 'text-w-negativo' : signo > 0 ? 'text-w-positivo' : 'text-w-texto'}`}>{monto}</span>
        </div>
        <h3 id={tituloId} className="mt-3 text-base font-semibold text-w-texto">¿De quién es este movimiento?</h3>
        <div className="mt-2 space-y-2">
          {personas.map((s, i) => (
            <button
              key={s.entidadId} type="button" disabled={deshabilitada} aria-keyshortcuts={String(i + 1)}
              onClick={() => onDecidir({ tipo: 'persona', entidadId: s.entidadId as string, nombre: s.nombre })}
              className={BOTON_SUGERENCIA}
            >
              <span aria-hidden="true" className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-w-borde text-xs font-bold text-w-texto">{i + 1}</span>
              <span className="min-w-0">
                <span className="block break-words">{s.nombre}</span>
                <span className="block break-words text-xs font-normal text-w-texto2">{TEXTO_PROBABILIDAD[nivelDeProbabilidad(s.puntaje)]}{s.motivo ? ` · ${s.motivo}` : ''}</span>
              </span>
            </button>
          ))}
          {personas.length === 0 && <p className="text-sm text-w-texto2">No hay una pista clara. Busca en la lista o márcalo como «No aplica».</p>}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={deshabilitada} onClick={onBuscar} className={BOTON_SECUNDARIO}>Buscar…</button>
          <button type="button" disabled={deshabilitada} aria-keyshortcuts="n" onClick={() => onDecidir({ tipo: 'no_aplica' })} className={BOTON_SECUNDARIO}>
            No aplica{sugiereNoAplica ? ' (sugerido)' : ''}
          </button>
          <button type="button" disabled={deshabilitada} onClick={() => onDecidir({ tipo: 'omitir' })} className={`${BOTON} border-transparent text-w-texto2 hover:bg-w-grupo`}>Omitir por ahora</button>
        </div>
        {!puedeDecidir && <p className="mt-2 text-xs text-w-texto2">Tienes acceso de solo consulta: no puedes asignar personas.</p>}
        {error && <p role="alert" className="mt-2 text-sm text-w-negativo">{error}</p>}
      </section>
    </li>
  );
}

export default TarjetaSinIdentificar;
