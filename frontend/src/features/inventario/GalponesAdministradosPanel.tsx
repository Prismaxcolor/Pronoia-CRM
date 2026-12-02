import { useEffect, useState, type FormEvent } from 'react';
import { ArrowUpRight, Check, Copy, UsersRound, Warehouse } from 'lucide-react';
import { ApiError, apiFetch, guardarSesionDeGalpon } from '../../services/api-client';
import { rutaGalpon } from '../../lib/operacion-galpon';

const ruta = '/api/galpones-administrados';
const accion = 'rounded-lg border border-border px-3 py-2 text-sm hover:bg-surface-alt disabled:opacity-50';
const campo = 'w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm';
type Galpon = { id: string; nombre: string; listo: boolean; web: string | null };
type GalponCompartido = { id: string; nombre: string; habilitado: boolean };
type Gerente = { id: string; nombre: string; email: string };
const mensaje = (error: unknown) => error instanceof ApiError && error.message && !error.message.startsWith('Error ')
  ? error.message : 'No se pudo completar la operación. Intenta nuevamente.';

function operacion<T>(id: string, body: unknown) {
  return apiFetch<T>(`${ruta}/${id}/operacion`, { method: 'POST', body, timeoutMs: 15000 });
}

function GalponAdministrado({ galpon, compartido, despuesDeCrear }: { galpon: Galpon; compartido?: boolean; despuesDeCrear?: (g: Galpon) => void }) {
  const [gerentes, setGerentes] = useState<Gerente[] | null>(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [enlace, setEnlace] = useState<'copiado' | 'visible' | null>(null);
  const ejecutar = async (fn: () => Promise<void>) => {
    setOcupado(true);
    setError('');
    try { await fn(); } catch (e) { setError(mensaje(e)); } finally { setOcupado(false); }
  };
  const apiGalpon = `/api/galpones-compartidos/${galpon.id}`;
  const cargar = async () => {
    if (compartido) {
      const { galpones } = await apiFetch<{ galpones: (GalponCompartido & { gerentes: Gerente[] })[] }>('/api/galpones-compartidos');
      setGerentes(galpones.find(g => g.id === galpon.id)?.gerentes ?? []);
      return;
    }
    setGerentes((await operacion<{ gerentes: Gerente[] }>(galpon.id, { tipo: 'gerentes' })).gerentes);
  };
  const alta = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formulario = e.currentTarget;
    const datos = new FormData(formulario);
    void ejecutar(async () => {
      if (compartido) await apiFetch(`${apiGalpon}/gerentes`, { method: 'POST', body: Object.fromEntries(datos) });
      else await operacion(galpon.id, { tipo: 'alta', ...Object.fromEntries(datos) });
      formulario.reset();
      await cargar();
    });
  };

  return (
    <li className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-5 motion-safe:animate-[content-in_0.25s_ease-out]">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#2449c5] text-white"><Warehouse size={22} aria-hidden /></span>
          <h3 className="truncate text-lg font-semibold tracking-tight">{galpon.nombre}</h3>
        </div>
        <div className="flex flex-wrap gap-2">
          {galpon.listo ? (
            <>
              <button className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#2449c5] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1c3ca8] disabled:opacity-50" disabled={ocupado || !galpon.web} onClick={() => void ejecutar(async () => {
                if (compartido && galpon.web) {
                  const { token } = await apiFetch<{ token: string }>(`${apiGalpon}/sesion`, { method: 'POST' });
                  guardarSesionDeGalpon(galpon.id, token);
                  window.location.assign(galpon.web);
                  return;
                }
                const { url } = await operacion<{ url: string }>(galpon.id, { tipo: 'entrada' });
                window.location.assign(url);
              })}>Abrir panel <ArrowUpRight size={16} aria-hidden /></button>
              <button className={`${accion} inline-flex items-center gap-2`} aria-expanded={gerentes !== null} disabled={ocupado || !galpon.web}
                onClick={() => { if (gerentes) setGerentes(null); else void ejecutar(cargar); }}>
                <UsersRound size={16} aria-hidden /> Gestionar accesos
              </button>
            </>
          ) : compartido ? <p className="text-sm text-text-muted">Pendiente de activación</p> : (
            <button className={accion} disabled={ocupado} onClick={() => void ejecutar(async () => {
              const { galpon: actualizado } = await apiFetch<{ galpon: Galpon }>(ruta, {
                method: 'POST', body: { nombre: galpon.nombre }, timeoutMs: 15000,
              });
              despuesDeCrear?.(actualizado);
            })}>Reintentar activación</button>
          )}
        </div>
      </div>
      {error && <p role="alert" className="mb-3 text-sm">{error}</p>}
      {gerentes && <div className="mt-4 space-y-4 border-t border-border pt-4 motion-safe:animate-[content-in_0.25s_ease-out]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-text-secondary">{gerentes.length} de 2 gerentes asignados</p>
          {galpon.web && <button className={`${accion} inline-flex items-center gap-2`} type="button" onClick={() => {
            const url = new URL(galpon.web!, window.location.origin).href;
            if (!navigator.clipboard) { setEnlace('visible'); return; }
            void navigator.clipboard.writeText(url).then(() => setEnlace('copiado'), () => setEnlace('visible'));
          }}>{enlace === 'copiado' ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
            {enlace === 'copiado' ? 'Enlace copiado' : 'Copiar enlace de inicio de sesión'}</button>}
        </div>
        {enlace === 'visible' && galpon.web && <a className="block break-all text-sm text-brand-600 underline" href={galpon.web}>{new URL(galpon.web, window.location.origin).href}</a>}
        {gerentes.map(g => <div key={g.id} className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm">{g.nombre} · {g.email}</span>
          <button className={accion} disabled={ocupado} onClick={() => {
            if (!window.confirm(`¿Retirar el acceso de ${g.nombre} a este galpón?`)) return;
            void ejecutar(async () => {
              if (compartido) await apiFetch(`${apiGalpon}/gerentes/${g.id}/retirar`, { method: 'POST' });
              else await operacion(galpon.id, { tipo: 'baja', usuarioId: g.id });
              await cargar();
            });
          }}>Retirar acceso</button>
        </div>)}
        {gerentes.length < 2 && <form onSubmit={alta} className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1.2fr_1fr]">
          <label className="text-sm">Nombre<input name="nombre" className={campo} required maxLength={80} /></label>
          <label className="text-sm">Correo<input name="email" className={campo} type="email" required maxLength={254} /></label>
          <label className="text-sm">Contraseña inicial<input name="password" className={campo} type="password" required minLength={12} autoComplete="new-password" /></label>
          <button className={`${accion} justify-self-start font-medium sm:col-start-1`} disabled={ocupado}>Asignar gerente</button>
        </form>}
      </div>}
    </li>
  );
}

export default function GalponesAdministradosPanel() {
  const [galpones, setGalpones] = useState<Galpon[] | null>(null);
  const [compartidos, setCompartidos] = useState<GalponCompartido[]>([]);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    let cancelado = false;
    void apiFetch<{ galpones: Galpon[] }>(ruta).then(r => {
      if (!cancelado) setGalpones(r.galpones);
    }).catch(async e => {
      if (cancelado) return;
      if (!(e instanceof ApiError) || ![403, 404].includes(e.status)) {
        setError(mensaje(e));
        return;
      }
      try {
        const r = await apiFetch<{ galpones: GalponCompartido[] }>('/api/galpones-compartidos');
        if (!cancelado) setCompartidos(r.galpones);
      } catch (error) {
        if (!cancelado && (!(error instanceof ApiError) || ![403, 404].includes(error.status))) setError(mensaje(error));
      }
    });
    return () => { cancelado = true; };
  }, []);

  const recordar = (g: Galpon) => setGalpones(previa => [...(previa ?? []).filter(p => p.id !== g.id), g]);
  const crear = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formulario = e.currentTarget;
    setOcupado(true);
    setError('');
    try {
      const { galpon } = await apiFetch<{ galpon: Galpon }>(ruta, {
        method: 'POST', body: { nombre: new FormData(formulario).get('nombre') }, timeoutMs: 15000,
      });
      recordar(galpon);
      formulario.reset();
    } catch (e) {
      setError(mensaje(e));
    } finally {
      setOcupado(false);
    }
  };

  if (!galpones && !compartidos.length && !error) return null;
  return <section aria-label="Galpones gerenciados" className="mb-8 space-y-3">
    <h2 className="text-lg font-semibold tracking-tight text-text-primary">Galpones gerenciados</h2>
    {error && <p role="alert" className="mb-3 text-sm">{error}</p>}
    {compartidos.length > 0 && <ul className="space-y-3">
      {compartidos.map(g => <GalponAdministrado key={g.id} compartido galpon={{
        id: g.id, nombre: g.nombre, listo: g.habilitado, web: rutaGalpon(g.id, g.nombre),
      }} />)}
    </ul>}
    {galpones && <>
      <form className="mb-4 flex flex-wrap items-end gap-2" onSubmit={crear}>
        <label className="text-sm">Nombre del galpón<input name="nombre" className={campo} required maxLength={80} /></label>
        <button className={accion} disabled={ocupado}>Crear galpón administrado</button>
      </form>
      <ul className="space-y-3">
        {galpones.map(g => <GalponAdministrado key={g.id} galpon={g} despuesDeCrear={recordar} />)}
      </ul>
    </>}
  </section>;
}
