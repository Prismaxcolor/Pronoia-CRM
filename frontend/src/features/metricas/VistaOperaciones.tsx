import SelectLegible from '../../components/SelectLegible';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { useAuth } from '../../hooks/use-auth-context';
import { apiFetch } from '../../services/api-client';
import { operacionGalpon } from '../../lib/operacion-galpon';
import { hoyLocal, rangoDeAtajo } from '../../lib/rango-fechas';
import { ControlSegmentado, EncabezadoPagina, SkeletonKpis, formatearFecha } from '../../components/ui';
import { AccionEncabezadoContext } from '../../components/ui/encabezado-accion-context';
import { useDashboardCarga } from '../dashboard/useDashboardCarga';
import { ErrorDeBloque } from '../dashboard/DashboardComun';
import { cargarInforme, tipoInforme, type Indicador, type InformeOperacion, type TipoInforme } from './operaciones-informe';

type Vista = 'pronoia' | 'alcoven' | 'consolidado';
const opciones = [
  { valor: 'pronoia', etiqueta: 'Solo Pronoia' },
  { valor: 'alcoven', etiqueta: 'Solo ALCOVEN' },
  { valor: 'consolidado', etiqueta: 'Pronoia + ALCOVEN' },
] as const;
const titulos: Record<TipoInforme, string> = {
  inicio: 'Indicadores de operación', compras: 'Compras', ventas: 'Ventas', materiales: 'Métricas de compras',
  inventario: 'Inventario', caja: 'Saldos de Wallet', proveedores: 'Saldos de proveedores', clientes: 'Saldos de clientes',
  merma: 'Transformaciones y merma', mesa: 'Mesa de cambio', nomina: 'Nómina', pesaje: 'Pesajes de compra',
};
const numero = new Intl.NumberFormat('es-VE', { maximumFractionDigits: 2 });
const kilos = new Intl.NumberFormat('es-VE', { maximumFractionDigits: 3 });
const Tendencia = lazy(() => import('./MetricasGraficas').then(m => ({ default: m.TendenciaCompras })));

function Indicadores({ items }: { items: Indicador[] }) {
  return <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
    {items.map(i => <div key={i.id} className="rounded-xl border border-border bg-surface px-4 py-3">
      <dt className="text-sm text-text-secondary">{i.titulo}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{(i.unidad === 'kg' ? kilos : numero).format(i.valor)} {i.unidad}</dd>
    </div>)}
  </dl>;
}

function Detalle({ nombre, dato }: { nombre: string; dato: InformeOperacion }) {
  return <section className="space-y-3">
    <h2 className="text-lg font-semibold">{nombre}</h2>
    <Indicadores items={dato.indicadores} />
    {dato.materiales && dato.materiales.length > 0 && <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
      {dato.materiales.map((m, i) => <div key={`${m.nombre}:${i}`} className="grid grid-cols-[1fr_auto] items-center gap-3 bg-surface px-4 py-2 text-sm sm:grid-cols-[1fr_auto_auto]">
        <span className="font-medium">{m.nombre}</span><span className="tabular-nums">{kilos.format(m.kg)} kg</span>
        <span className="text-text-secondary tabular-nums">{numero.format(m.costo)} USD</span>
      </div>)}
    </div>}
    {dato.facturas && <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full text-left text-sm">
        <thead className="bg-surface-hover text-text-secondary"><tr>
          <th className="px-4 py-2">Factura</th><th className="px-4 py-2">Tercero</th>
          <th className="px-4 py-2">Fecha</th><th className="px-4 py-2">Estado</th><th className="px-4 py-2 text-right">Total USD</th>
        </tr></thead>
        <tbody>
          {dato.facturas.map(f => <tr key={f.id} className="border-t border-border bg-surface">
            <td className="px-4 py-2 font-medium">{f.codigo ?? '—'}</td><td className="px-4 py-2">{f.nombreEntidad ?? '—'}</td>
            <td className="px-4 py-2">{formatearFecha(f.createdAt.slice(0, 10))}</td><td className="px-4 py-2 capitalize">{f.estado}</td>
            <td className="px-4 py-2 text-right tabular-nums">{numero.format(f.total)}</td>
          </tr>)}
          {!dato.facturas.length && <tr><td className="px-4 py-3 text-text-secondary" colSpan={5}>Sin facturas en este periodo.</td></tr>}
        </tbody>
      </table>
    </div>}
  </section>;
}

export default function VistaOperaciones({ children }: { children: ReactNode }) {
  const { usuario } = useAuth();
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const tipo = tipoInforme(pathname, params.get('seccion'));
  const [vista, setVista] = useState<Vista>('pronoia');
  const acceso = useDashboardCarga({
    permitido: Boolean(usuario?.rol === 'superadmin' && !operacionGalpon && tipo),
    clave: usuario?.id,
    cargar: async () => {
      const { galpones } = await apiFetch<{ galpones: { id: string; nombre: string; habilitado: boolean }[] }>('/api/galpones-compartidos');
      return galpones.find(g => g.nombre.toUpperCase() === 'ALCOVEN' && g.habilitado)?.id;
    },
  });
  const alcoven = acceso.estado === 'listo' ? acceso.dato : undefined;
  const base = rangoDeAtajo(tipo === 'inicio' ? '7d' : '30d', hoyLocal());
  const desde = params.get('desde') ?? base.desde ?? '';
  const hasta = params.get('hasta') ?? base.hasta ?? '';
  const periodo = tipo === 'inicio' || tipo === 'compras' || tipo === 'ventas' || tipo === 'materiales';
  const valido = !periodo || Boolean(desde && hasta && desde <= hasta);
  const informe = useDashboardCarga({
    permitido: Boolean(tipo && alcoven && vista !== 'pronoia' && valido),
    clave: `${usuario?.id}|${tipo}|${alcoven}|${vista}|${desde}|${hasta}`,
    cargar: async () => {
      const { token } = await apiFetch<{ token: string }>(`/api/galpones-compartidos/${alcoven}/sesion`, { method: 'POST' });
      const [nueva, principal] = await Promise.all([
        cargarInforme(tipo!, token, desde, hasta),
        vista === 'consolidado' ? cargarInforme(tipo!, null, desde, hasta) : Promise.resolve(null),
      ]);
      return { nueva, principal };
    },
  });

  if (!alcoven || !tipo) return children;
  const principal = informe.estado === 'listo' ? informe.dato.principal : null;
  const nueva = informe.estado === 'listo' ? informe.dato.nueva : null;
  const lineas = nueva?.lineasCompra ? [...(principal?.lineasCompra ?? []), ...nueva.lineasCompra] : null;
  const totales = principal && nueva ? principal.indicadores.flatMap(i => {
    const otro = nueva.indicadores.find(j => j.id === i.id && j.unidad === i.unidad);
    return otro ? [{ ...i, valor: i.valor + otro.valor }] : [];
  }) : null;
  const cambiarFecha = (clave: string, valor: string) => setParams(previa => {
    const nueva = new URLSearchParams(previa);
    if (valor) nueva.set(clave, valor);
    else nueva.delete(clave);
    return nueva;
  }, { replace: true });

  const selector = (
    <div className="relative inline-flex print:hidden">
      <SelectLegible
        aria-label="Operación del informe"
        value={vista}
        onChange={e => setVista(e.target.value as Vista)}
        className="min-h-10 cursor-pointer appearance-none rounded-lg border border-border bg-surface py-1.5 pl-3 pr-8 text-sm font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 sm:min-h-8"
      >
        {opciones.map(opcion => <option key={opcion.valor} value={opcion.valor}>{opcion.etiqueta}</option>)}
      </SelectLegible>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-text-secondary" />
    </div>
  );
  return <AccionEncabezadoContext.Provider value={selector}>
    {vista === 'pronoia' ? children : <div className="max-w-7xl space-y-5 motion-safe:animate-[content-in_0.25s_ease-out]">
      <EncabezadoPagina titulo={titulos[tipo]} subtitulo={vista === 'consolidado' ? 'Pronoia y ALCOVEN' : 'ALCOVEN'} />
      {pathname === '/metricas' && <ControlSegmentado etiquetaAria="Sección de Métricas"
        opciones={[{ valor: 'compras', etiqueta: 'Compras' }, { valor: 'inventario', etiqueta: 'Inventario' }]}
        valor={tipo === 'inventario' ? 'inventario' : 'compras'} onCambiar={valor => cambiarFecha('seccion', valor)} />}
      {periodo && <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">Desde <input type="date" value={desde} onChange={e => cambiarFecha('desde', e.target.value)} className="ml-1 rounded-lg border border-border bg-surface p-2" /></label>
        <label className="text-sm">Hasta <input type="date" value={hasta} onChange={e => cambiarFecha('hasta', e.target.value)} className="ml-1 rounded-lg border border-border bg-surface p-2" /></label>
      </div>}
      {!valido && <p role="status">Selecciona un rango de fechas válido.</p>}
      {informe.estado === 'cargando' && <SkeletonKpis />}
      {informe.estado === 'error' && <ErrorDeBloque mensaje={informe.mensaje} onReintentar={informe.recargar} />}
      {totales && <section className="space-y-3"><h2 className="text-lg font-semibold">Total de las dos operaciones</h2><Indicadores items={totales} /></section>}
      {lineas && <Suspense fallback={<p className="text-sm text-text-secondary">Cargando gráfica…</p>}>
        <Tendencia lineas={lineas} desde={desde} hasta={hasta} />
      </Suspense>}
      {principal && <Detalle nombre="Pronoia" dato={principal} />}
      {nueva && <Detalle nombre="ALCOVEN" dato={nueva} />}
    </div>}
  </AccionEncabezadoContext.Provider>;
}
