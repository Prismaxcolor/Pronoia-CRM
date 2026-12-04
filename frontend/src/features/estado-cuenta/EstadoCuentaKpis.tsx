import { Banknote, FileText, Scale } from 'lucide-react';
import { GrillaKpis, TarjetaKpi, formatearUsdDecimales } from '../../components/ui';
import type { KpisEstadoCuenta } from '../../lib/terceros-kpis';
import type { TipoEntidad } from '../../services/estado-cuenta-service';
import { lecturaSaldo } from '@shared/types/estado-cuenta-totales.js';
import { etiquetasEntroSalio } from './estado-cuenta-comun';

interface Props {
  tipo: TipoEntidad;
  kpis: KpisEstadoCuenta;
  /** true si hay filtro de fechas: las cifras son solo de ese periodo. */
  conFiltroFechas: boolean;
  /** Saldo real de hoy de toda la cuenta; con filtro de fechas se muestra aparte del saldo del periodo. */
  saldoActual: number;
}

/** "Nos debe 120,50 USD" / "Le debemos 80,00 USD" / "Cuenta al día". */
function textoLectura(tipo: TipoEntidad, saldo: number): string {
  const l = lecturaSaldo(tipo, saldo);
  return l.situacion === 'al_dia' ? l.texto : `${l.texto} ${formatearUsdDecimales(l.monto, 2)}`;
}

/** Los 3 indicadores del estado de cuenta simple: lo facturado, lo pagado/cobrado (adelantos y anticipos incluidos)
 *  y el saldo, con "Entró/Salió" según la cuenta (proveedor: factura = Entró, pago = Salió; cliente: al revés), con la lectura de quién debe a quién. Son los `totales` del servidor (misma cifra de la lista de proveedores/clientes). */
function EstadoCuentaKpis({ tipo, kpis, conFiltroFechas, saldoActual }: Props) {
  const esProveedor = tipo === 'proveedor';
  const rotulos = etiquetasEntroSalio(tipo);
  const periodo = conFiltroFechas ? 'del periodo filtrado' : 'de todo el historial';

  return (
    <>
    {conFiltroFechas && <SaldoActualAviso tipo={tipo} saldoActual={saldoActual} saldoPeriodo={kpis.saldo} />}
    <GrillaKpis>
      <TarjetaKpi
        titulo={rotulos.tituloCargo}
        icono={<FileText size={16} />}
        ayuda={`Lo que ${rotulos.tituloCargo.toLowerCase()}, en USD: la suma de las facturas (sin las anuladas) y de las notas de débito vigentes ${periodo}. Es lo que hace subir el saldo.`}
        valor={formatearUsdDecimales(kpis.facturado, 2)}
        subtitulo={`Facturas · ${periodo}`}
        comparacion={null}
      />
      <TarjetaKpi
        titulo={rotulos.tituloAbono}
        icono={<Banknote size={16} />}
        ayuda={`Lo que ${rotulos.tituloAbono.toLowerCase()}, en USD: la suma de ${esProveedor ? 'pagos y adelantos' : 'cobros y anticipos'} (y de las notas de crédito vigentes) ${periodo}. Es lo que hace bajar el saldo.`}
        valor={formatearUsdDecimales(kpis.pagado, 2)}
        subtitulo={`${esProveedor ? 'Pagos y adelantos' : 'Cobros y anticipos'} · ${periodo}`}
        comparacion={null}
      />
      <TarjetaKpi
        titulo={conFiltroFechas ? 'Saldo del periodo' : esProveedor ? 'Saldo actual' : 'Saldo'}
        icono={<Scale size={16} />}
        ayuda={`Facturas y notas de débito menos ${esProveedor ? 'pagos y adelantos' : 'cobros y anticipos'} y notas de crédito, en USD. ${esProveedor ? 'Positivo: le debemos al proveedor. Negativo: tenemos saldo a favor.' : 'Positivo: el cliente nos debe. Negativo: le debemos al cliente (pagó o anticipó de más).'}`}
        valor={formatearUsdDecimales(kpis.saldo, 2)}
        subtitulo={textoLectura(tipo, kpis.saldo)}
        comparacion={null}
      />
    </GrillaKpis>
    </>
  );
}

/** Con filtro de fechas las cifras de abajo son solo del periodo: aquí se deja siempre a la vista el saldo real de hoy. */
function SaldoActualAviso({ tipo, saldoActual, saldoPeriodo }: { tipo: TipoEntidad; saldoActual: number; saldoPeriodo: number }) {
  return (
    <div role="status" className="mb-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 rounded-xl border border-border bg-surface-alt px-4 py-3">
      <div>
        <p className="text-xs font-medium text-text-secondary">Saldo actual de la cuenta (hoy, todo el historial)</p>
        <p className="text-xl font-bold tabular-nums text-text-primary">{formatearUsdDecimales(saldoActual, 2)} <span className="text-sm font-normal text-text-secondary">{textoLectura(tipo, saldoActual)}</span></p>
      </div>
      <p className="text-xs text-text-secondary">Saldo del periodo filtrado: <span className="font-semibold tabular-nums text-text-primary">{formatearUsdDecimales(saldoPeriodo, 2)}</span></p>
    </div>
  );
}

export default EstadoCuentaKpis;
