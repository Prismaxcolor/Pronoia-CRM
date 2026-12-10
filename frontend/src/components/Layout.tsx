import { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Menu } from 'lucide-react';
import logoAlcoven from '../assets/logo-alcoven.png';
import Sidebar from './Sidebar';
import Blob from '../features/blob/Blob';
import BannerVincularTelegram from '../features/llaves/BannerVincularTelegram';
import EstadoConexion from './EstadoConexion';
import IndicadorPendientes from '../features/pendientes/IndicadorPendientes';
import { useAuth } from '../hooks/use-auth-context';
import { useSolicitudesLlavePendientes } from '../hooks/use-solicitudes-llave-pendientes';
import { instalarTituloSelects } from '../lib/titulo-selects';
import { apiFetch } from '../services/api-client';
import { esGalpon, nombreOperacion, operacionGalpon } from '../lib/operacion-galpon';
import VistaOperaciones from '../features/metricas/VistaOperaciones';

function Layout() {
  // El contenedor externo estaba en min-h-screen (crece con el contenido en
  // vez de quedar acotado a la pantalla), así que ni <main> ni el <aside> del
  // menú llegaban a tener scroll propio: scrolleaba la ventana completa, y
  // resetearla también arrastraba el menú a su posición inicial. Con h-screen
  // acá y en Sidebar, cada uno queda con su overflow-y-auto real e
  // independiente — resetear <main> al cambiar de ruta ya no toca el menú.
  const mainRef = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const [menuAbierto, setMenuAbierto] = useState(false);
  const { usuario } = useAuth();
  const puedeVolverAlPanelGeneral = Boolean(operacionGalpon && usuario?.puedeVolverAlPanelGeneral);
  const mostrarOperacionActiva = esGalpon && (!operacionGalpon?.alcoven || puedeVolverAlPanelGeneral);
  const llavesPendientes = useSolicitudesLlavePendientes(usuario?.rol === 'superadmin' && !operacionGalpon);
  const [galpon, setGalpon] = useState<string | null>(null);
  const usuarioId = usuario?.id;
  useEffect(() => {
    if (!import.meta.env.VITE_GALPON_INSTANCIA || !usuarioId) return;
    let cancelado = false;
    void apiFetch<{ nombre: string }>('/api/galpon-instancia/info').then(info => {
      if (!cancelado) setGalpon(info.nombre);
    }).catch(() => undefined);
    return () => { cancelado = true; };
  }, [usuarioId]);

  useEffect(() => {
    mainRef.current?.scrollTo(0, 0);
  }, [pathname]);

  // Los selects angostos cortan el texto elegido: al pasar el cursor o enfocarlos se ve completo (tooltip).
  useEffect(() => instalarTituloSelects(), []);

  // El drawer del menú no debe seguir abierto al cambiar de pantalla
  // (estado derivado durante el render, no en un efecto).
  const [pathnameAnterior, setPathnameAnterior] = useState(pathname);
  if (pathname !== pathnameAnterior) {
    setPathnameAnterior(pathname);
    setMenuAbierto(false);
  }

  return (
    // fixed inset-0: el contenedor ocupa exactamente la pantalla visible y no aporta altura al
    // documento, así la ventana nunca se desplaza (antes, con h-dvh, en Chrome móvil la ventana
    // podía moverse unos píxeles, esconder la barra superior y dejar al descubierto el fondo
    // blanco; con overscroll-y-contain en <main> ya no había cómo volver a subirla).
    // Antes: h-dvh (viewport dinámico), no h-screen (100vh fijo) — en mobile, 100vh
    // no se ajusta cuando la barra de direcciones del navegador aparece o
    // desaparece, y deja una franja sin poder scrollear antes de llegar al
    // borde real del contenido (se siente como "topar con una pared").
    <div className="fixed inset-0 flex bg-surface-alt print:static print:block print:h-auto print:bg-white">
      <Sidebar abierto={menuAbierto} onCerrar={() => setMenuAbierto(false)} llavesPendientes={llavesPendientes} />
      <div className="flex-1 flex flex-col min-w-0">
        <EstadoConexion />
        <IndicadorPendientes />
        {/* Barra superior solo en mobile — el sidebar normal ya cumple esta función en desktop.
            Mismo azul oscuro que el sidebar (bg-brand-900): el logo es blanco sobre fondo
            transparente, en una barra clara desaparecía. */}
        <header className="md:hidden flex items-center gap-3 px-4 h-14 marca-fija bg-brand-900 shrink-0 print:hidden">
          <button
            type="button"
            onClick={() => setMenuAbierto(true)}
            className="p-2 -ml-2 text-brand-200 hover:text-white"
            aria-label="Abrir menú"
          >
            <Menu size={22} />
          </button>
          {operacionGalpon?.alcoven ? (
            <img src={logoAlcoven} alt={nombreOperacion} className="max-h-11 w-auto" />
          ) : (
            <>
              <img src="/logo-pronoia.png" alt="" className="w-6 h-6" />
              <span className="font-semibold text-white">{nombreOperacion}</span>
            </>
          )}
        </header>
        {mostrarOperacionActiva && <section aria-label="Operación activa" className="flex items-center justify-between border-b border-border bg-brand-600 px-4 py-2 text-sm font-semibold text-white">
          {operacionGalpon?.alcoven ? (
            <img src="/isotipo-alcoven-transparente.png" alt={nombreOperacion} className="size-6 rounded" />
          ) : <span>{galpon ?? 'Galpón con administración propia'}</span>}
          {puedeVolverAlPanelGeneral && (
            <a href="/inventario-legacy?pestana=almacenes" className="underline">Volver al panel general</a>
          )}
        </section>}
        {!operacionGalpon && <BannerVincularTelegram />}
        {/* overscroll-y-contain: al llegar al borde de este scroll, no
            encadena el scroll hacia el body de atrás (rebote raro en mobile). */}
        <main ref={mainRef} className="flex-1 p-4 md:p-8 overflow-y-auto overscroll-y-contain print:p-0 print:overflow-visible">
          <VistaOperaciones>
            <div key={pathname} className="motion-safe:animate-[content-in_0.25s_ease-out]">
              <Outlet />
            </div>
          </VistaOperaciones>
        </main>
      </div>
      <Blob />
    </div>
  );
}

export default Layout;
