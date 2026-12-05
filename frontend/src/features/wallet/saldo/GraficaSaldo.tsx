import { useMemo } from 'react';
import { AnuncioActivo, TooltipGrafica } from '../../../components/ui/graficas/compartido';
import { calcularEjeY, escalaLineal, posicionesX, rutaAreaMonotona, rutaCurvaMonotona } from '../../../lib/graficas';
import { indicesEtiquetasLegibles } from '../estadisticas/estadisticas-curvas';
import { TablaAccesible } from '../estadisticas/elementos';
import { ANCHO_GRAFICA, MARGEN_GRAFICA, margenIzquierdo } from '../estadisticas/graficas-estilos';
import { useCursorGrafica } from '../estadisticas/useCursorGrafica';
import { dominioY, etiquetaDiaCorta, etiquetasEjeSaldo, marcaEjeY, textoMontoGrafica, type PuntoGrafica } from './saldo-grafica-logica';

const ALTO_GRAFICA_SALDO = 200;
const MAX_ETIQUETAS_SALDO = 4;
const TRAZO_MINIMO = '6 4';

interface Props {
  puntos: readonly PuntoGrafica[];
  /** "Hoy" de la zona de negocio (AAAA-MM-DD): el último día se rotula "Hoy". */
  hoyIso: string;
  /** Moneda de la serie: USD en el total, la de la cuenta en el detalle. */
  moneda: string;
  ocultar: boolean;
  /** Saldo mínimo de la cuenta (línea roja discontinua); null o ausente = sin línea. */
  minimo?: number | null;
  etiquetaAria: string;
}

/**
 * Área de saldo diario (INI-21, CTA-13) con la línea roja discontinua del saldo mínimo (CTA-14). Mismo estilo y cursor que las
 * gráficas de Estadísticas: tooltip por día con ratón, toque y flechas; tabla solo para lectores de pantalla. Un día sin dato
 * (sin conversión a USD) no se dibuja. Con "Ocultar cantidades" no hay montos en el eje ni en el tooltip.
 */
function GraficaSaldo({ puntos, hoyIso, moneda, ocultar, minimo = null, etiquetaAria }: Props) {
  const izq = margenIzquierdo(ocultar);
  const { arriba, abajo, derecha } = MARGEN_GRAFICA;
  const geo = useMemo(() => {
    const dom = dominioY(puntos, minimo);
    const eje = calcularEjeY(dom.min, dom.max, 3);
    const y = escalaLineal(eje.max, eje.min, arriba, ALTO_GRAFICA_SALDO - abajo);
    const xs = posicionesX(puntos.length, izq, ANCHO_GRAFICA - derecha);
    const visibles = puntos.map((p, i) => ({ p, i })).filter(v => v.p.valor !== null);
    const linea = visibles.map(v => ({ x: xs[v.i], y: y(v.p.valor as number) }));
    return { eje, y, xs, visibles, linea };
  }, [puntos, minimo, izq, arriba, abajo, derecha]);
  const { eje, y, xs, visibles, linea } = geo;
  const { ref, escala, indice, manejadores } = useCursorGrafica(linea.map(l => l.x), ANCHO_GRAFICA);
  const etiquetas = etiquetasEjeSaldo(puntos, hoyIso);
  const activo = indice === null ? null : visibles[indice];
  const fmt = (v: number | null): string => textoMontoGrafica(v, moneda, ocultar);
  const textoActivo = activo ? `${etiquetaDiaCorta(activo.p.fecha, hoyIso)}: ${fmt(activo.p.valor)}${activo.p.sinTasa ? ' (sin tasa del día)' : ''}` : '';

  return (
    <figure className="m-0">
      <div
        ref={ref}
        role="group"
        tabIndex={0}
        aria-label={`${etiquetaAria}. Usa las flechas para recorrer los días.`}
        {...manejadores}
        className="relative touch-pan-y rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento"
      >
        <svg viewBox={`0 0 ${ANCHO_GRAFICA} ${ALTO_GRAFICA_SALDO}`} className="block h-auto w-full" aria-hidden="true">
          {eje.ticks.map(t => (
            <g key={t}>
              <line x1={izq} x2={ANCHO_GRAFICA - derecha} y1={y(t)} y2={y(t)} className={t === 0 ? 'stroke-w-texto2' : 'stroke-w-borde'} strokeWidth={t === 0 ? 1 : 0.5} />
              {!ocultar && <text x={izq - 6} y={y(t) + 4} textAnchor="end" className="fill-w-texto2" fontSize="11">{marcaEjeY(t, ocultar)}</text>}
            </g>
          ))}
          {linea.length > 1 && <path d={rutaAreaMonotona(linea, y(0))} className="fill-w-acento" opacity={0.18} />}
          {linea.length > 1 && <path d={rutaCurvaMonotona(linea)} fill="none" className="stroke-w-acento" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />}
          {linea.length === 1 && <circle cx={linea[0].x} cy={linea[0].y} r={3} className="fill-w-acento" />}
          {minimo !== null && (
            <g>
              <line x1={izq} x2={ANCHO_GRAFICA - derecha} y1={y(minimo)} y2={y(minimo)} className="stroke-w-negativo" strokeWidth={1.5} strokeDasharray={TRAZO_MINIMO} />
              <text x={ANCHO_GRAFICA - derecha} y={y(minimo) - 4} textAnchor="end" className="fill-w-negativo" fontSize="11" fontWeight={600}>
                {ocultar ? 'Saldo mínimo' : `Mínimo ${fmt(minimo)}`}
              </text>
            </g>
          )}
          {indice !== null && <line x1={linea[indice].x} x2={linea[indice].x} y1={arriba} y2={ALTO_GRAFICA_SALDO - abajo} className="stroke-w-texto2" strokeDasharray="3 3" strokeWidth={1} />}
          {indice !== null && <circle cx={linea[indice].x} cy={linea[indice].y} r={4.5} className="fill-w-acento stroke-w-tarjeta" strokeWidth={2} />}
          {indicesEtiquetasLegibles(etiquetas, xs, MAX_ETIQUETAS_SALDO).map(i => (
            <text key={puntos[i].fecha} x={xs[i]} y={ALTO_GRAFICA_SALDO - 8} textAnchor={i === 0 ? 'start' : i === puntos.length - 1 ? 'end' : 'middle'} className="fill-w-texto2" fontSize="11" fontWeight={i === puntos.length - 1 && etiquetas[i] === 'Hoy' ? 700 : 400}>{etiquetas[i]}</text>
          ))}
        </svg>
        {activo && indice !== null && (
          <TooltipGrafica x={linea[indice].x * escala} y={linea[indice].y * escala} anchoContenedor={ANCHO_GRAFICA * escala}>
            <p className="font-semibold">{etiquetaDiaCorta(activo.p.fecha, hoyIso)}</p>
            <p className="tabular-nums">{fmt(activo.p.valor)}</p>
            {activo.p.sinTasa && <p className="text-w-texto2">Sin tasa del día</p>}
          </TooltipGrafica>
        )}
      </div>
      <AnuncioActivo texto={textoActivo} />
      <TablaAccesible
        titulo={etiquetaAria}
        columnas={['Día', 'Saldo']}
        filas={puntos.map(p => [etiquetaDiaCorta(p.fecha, hoyIso), `${fmt(p.valor)}${p.sinTasa ? ' (sin tasa del día)' : ''}`])}
      />
    </figure>
  );
}

export default GraficaSaldo;
