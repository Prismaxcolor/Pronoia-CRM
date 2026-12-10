import { useMemo } from 'react';
import { AnuncioActivo, TooltipGrafica } from '../../../components/ui/graficas/compartido';
import { escalaLineal, rutaAreaMonotona, rutaCurvaMonotona } from '../../../lib/graficas';
import { formatearCompacto, formatearFecha, formatearFechaCorta } from '../../../lib/formato';
import { etiquetasEjeX, indicesEtiquetasLegibles } from './estadisticas-curvas';
import { ejeAutoescala, type PuntoTendencia } from './estadisticas-saldo-historico';
import { TablaAccesible } from './elementos';
import { ALTO_GRAFICA, ANCHO_GRAFICA, MARGEN_GRAFICA, MAX_ETIQUETAS_X, margenIzquierdo } from './graficas-estilos';
import { useCursorGrafica } from './useCursorGrafica';

interface Props {
  puntos: readonly PuntoTendencia[];
  /** El período llega hasta hoy: el último punto se rotula "Hoy". */
  terminaHoy: boolean;
  ocultar: boolean;
  fmt: (monto: number) => string;
  etiquetaAria: string;
}

const TEXTO_SIN_TASA = 'Sin tasa del día: usa la última tasa disponible';

function textoPunto(p: PuntoTendencia, fmt: (m: number) => string): string {
  return `${formatearFecha(p.fecha)}: ${fmt(p.usd)}${p.sinTasaDelDia ? `. ${TEXTO_SIN_TASA}` : ''}`;
}

/** Curva del saldo total en USD, un punto por día (EST-01). El eje Y se autoescala (no siempre arranca en 0). Los días en que
 *  alguna cuenta en Bs usó una tasa que no es del día se marcan con un anillo y lo dice el tooltip. Sin montos en los ejes
 *  cuando se ocultan las cantidades. */
export default function GraficaSaldo({ puntos, terminaHoy, ocultar, fmt, etiquetaAria }: Props) {
  const izq = margenIzquierdo(ocultar);
  const { arriba, abajo, derecha } = MARGEN_GRAFICA;
  const geo = useMemo(() => {
    const valores = puntos.map(p => p.usd);
    const eje = ejeAutoescala(Math.min(...valores), Math.max(...valores), 4);
    const y = escalaLineal(eje.max, eje.min, arriba, ALTO_GRAFICA - abajo);
    const ancho = ANCHO_GRAFICA - izq - derecha;
    const centros = puntos.map((_, i) => izq + (puntos.length === 1 ? ancho / 2 : (i * ancho) / (puntos.length - 1)));
    return { eje, y, centros };
  }, [puntos, izq, arriba, abajo, derecha]);
  const { eje, y, centros } = geo;
  const { ref, escala, indice, manejadores } = useCursorGrafica(centros, ANCHO_GRAFICA);
  const linea = puntos.map((p, i) => ({ x: centros[i], y: y(p.usd) }));
  const etiquetas = etiquetasEjeX(puntos.map(p => formatearFechaCorta(p.fecha)), 'dia', terminaHoy);
  const activo = indice === null ? null : puntos[indice];
  return (
    <figure className="m-0">
      <div ref={ref} role="group" tabIndex={0} aria-label={`${etiquetaAria}. Usa las flechas para recorrer los días.`} {...manejadores}
        className="relative touch-pan-y rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento">
        <svg viewBox={`0 0 ${ANCHO_GRAFICA} ${ALTO_GRAFICA}`} className="block h-auto w-full" aria-hidden="true">
          {eje.ticks.map(t => (
            <g key={t}>
              <line x1={izq} x2={ANCHO_GRAFICA - derecha} y1={y(t)} y2={y(t)} className={t === 0 ? 'stroke-w-texto2' : 'stroke-w-borde'} strokeWidth={t === 0 ? 1 : 0.5} strokeDasharray={t === 0 ? undefined : '3 4'} />
              {!ocultar && <text x={izq - 6} y={y(t) + 4} textAnchor="end" className="fill-w-texto2" fontSize="11">{formatearCompacto(t)}</text>}
            </g>
          ))}
          {linea.length > 1 && <path d={rutaAreaMonotona(linea, ALTO_GRAFICA - abajo)} className="fill-w-acento" opacity={0.15} />}
          {linea.length > 1 && <path d={rutaCurvaMonotona(linea)} fill="none" className="stroke-w-acento" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />}
          {linea.length === 1 && <circle cx={linea[0].x} cy={linea[0].y} r={3} className="fill-w-acento" />}
          {puntos.map((p, i) => p.sinTasaDelDia && <circle key={p.fecha} cx={linea[i].x} cy={linea[i].y} r={3.5} className="fill-w-tarjeta stroke-w-texto2" strokeWidth={1.5} />)}
          {indice !== null && <line x1={centros[indice]} x2={centros[indice]} y1={arriba} y2={ALTO_GRAFICA - abajo} className="stroke-w-texto2" strokeDasharray="3 3" strokeWidth={1} />}
          {indice !== null && <circle cx={linea[indice].x} cy={linea[indice].y} r={4.5} className="fill-w-acento stroke-w-tarjeta" strokeWidth={2} />}
          {indicesEtiquetasLegibles(etiquetas, centros, MAX_ETIQUETAS_X).map(i => (
            <text key={puntos[i].fecha} x={centros[i]} y={ALTO_GRAFICA - 8} textAnchor={i === 0 ? 'start' : i === puntos.length - 1 ? 'end' : 'middle'} className="fill-w-texto2" fontSize="11"
              fontWeight={i === puntos.length - 1 && terminaHoy ? 700 : 400}>{etiquetas[i]}</text>
          ))}
        </svg>
        {activo && indice !== null && (
          <TooltipGrafica x={centros[indice] * escala} y={linea[indice].y * escala} anchoContenedor={ANCHO_GRAFICA * escala}>
            <p className="font-semibold">{formatearFecha(activo.fecha)}</p>
            <p className="tabular-nums text-w-acento">{fmt(activo.usd)}</p>
            {activo.sinTasaDelDia && <p className="text-w-texto2">{TEXTO_SIN_TASA}</p>}
          </TooltipGrafica>
        )}
      </div>
      <AnuncioActivo texto={activo ? textoPunto(activo, fmt) : ''} />
      <TablaAccesible titulo={etiquetaAria} columnas={['Día', 'Saldo en USD', 'Tasa']} filas={puntos.map(p => [formatearFecha(p.fecha), fmt(p.usd), p.sinTasaDelDia ? 'sin tasa del día' : 'del día'])} />
    </figure>
  );
}
