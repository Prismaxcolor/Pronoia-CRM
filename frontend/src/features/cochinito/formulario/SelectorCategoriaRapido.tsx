import ImagenDeOperacion from '../../../components/ImagenDeOperacion';
import { useId, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import type { CategoriaWallet } from '@shared/types/index.js';
import { colorTextoSobre } from '../categorias/categorias-logica';
import {
  aCategoriaElegida, aplanarGrupos, buscarCategorias, gruposParaTipo, itemsMasFrecuentes, leerHistorial,
  type CategoriaElegida, type ItemCategoria, type TipoCategoriaRapida,
} from './categoria-rapida-logica';

interface Props {
  tipo: TipoCategoriaRapida;
  /** Categoría marcada (null = ninguna todavía). */
  categoriaId: string | null;
  onElegir: (cat: CategoriaElegida) => void;
  categorias: ReadonlyArray<CategoriaWallet>;
  /** Para separar el historial de "Más frecuente" por persona. */
  usuarioId?: string;
}

const FILA = 'flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento';

function Circulo({ item, grande = false }: { item: ItemCategoria; grande?: boolean }) {
  const tam = grande ? 'h-12 w-12 text-lg' : 'h-9 w-9 text-sm';
  const clase = `${tam} flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold`;
  if (item.imagenUrl) return <ImagenDeOperacion src={item.imagenUrl} alt="" loading="lazy" decoding="async" className={`${clase} bg-surface object-cover`} />;
  return <span aria-hidden="true" className={clase} style={{ backgroundColor: item.color, color: colorTextoSobre(item.color) }}>{item.nombre.trim().charAt(0).toUpperCase() || '?'}</span>;
}

function FilaItem({ item, marcado, onElegir, detalle }: { item: ItemCategoria; marcado: boolean; onElegir: () => void; detalle?: string | null }) {
  return (
    <button type="button" onClick={onElegir} aria-pressed={marcado} className={`${FILA} ${marcado ? 'bg-w-grupo' : 'hover:bg-w-grupo'}`}>
      <Circulo item={item} />
      <span className="min-w-0 flex-1">
        <span className="block break-words text-sm text-w-texto">{item.nombre}</span>
        {detalle && <span className="block break-words text-xs text-w-texto2">{detalle}</span>}
      </span>
      {marcado && <span className="text-xs font-medium text-w-acento">Elegida</span>}
    </button>
  );
}

function MasFrecuente({ items, categoriaId, onElegir }: { items: ItemCategoria[]; categoriaId: string | null; onElegir: (i: ItemCategoria) => void }) {
  if (items.length === 0) return null;
  return (
    <section aria-label="Más frecuente">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-w-texto2">Más frecuente</h3>
      <ul className="grid grid-cols-4 gap-2">
        {items.map(i => (
          <li key={i.id}>
            <button
              type="button"
              onClick={() => onElegir(i)}
              aria-pressed={i.id === categoriaId}
              className={`flex w-full flex-col items-center gap-1 rounded-lg p-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento ${i.id === categoriaId ? 'bg-w-grupo' : 'hover:bg-w-grupo'}`}
            >
              <Circulo item={i} grande />
              <span className="line-clamp-2 w-full break-words text-center text-xs text-w-texto" title={i.nombre}>{i.nombre}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Selector de categoría del formulario "+": "Más frecuente", buscador y todas las categorías en DOS niveles
 * (D-09). Una categoría con subcategorías se despliega con "General" (la propia categoría) y sus subcategorías,
 * que heredan el color del padre. Se muestra en línea; el modal decide dónde colocarlo (hoja, pantalla, etc.).
 */
function SelectorCategoriaRapido({ tipo, categoriaId, onElegir, categorias, usuarioId }: Props) {
  const base = useId();
  const [texto, setTexto] = useState('');
  const [abiertaId, setAbiertaId] = useState<string | null>(null);
  const grupos = useMemo(() => gruposParaTipo(categorias, tipo), [categorias, tipo]);
  const items = useMemo(() => aplanarGrupos(grupos), [grupos]);
  const frecuentes = useMemo(() => itemsMasFrecuentes(items, leerHistorial(tipo, usuarioId)), [items, tipo, usuarioId]);
  const resultados = useMemo(() => buscarCategorias(items, texto), [items, texto]);
  const buscando = texto.trim() !== '';
  const elegir = (i: ItemCategoria) => onElegir(aCategoriaElegida(i));
  const padreDeMarcada = items.find(i => i.id === categoriaId)?.padreId ?? null;

  if (grupos.length === 0) return <p className="text-sm text-w-texto2">No hay categorías disponibles para este tipo de registro.</p>;

  return (
    <div className="space-y-4">
      <div className="relative">
        <label htmlFor={`${base}-buscar`} className="sr-only">Buscar categoría</label>
        <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-w-texto2" />
        <input
          id={`${base}-buscar`}
          type="search"
          value={texto}
          onChange={e => setTexto(e.target.value)}
          placeholder="Buscar categoría…"
          autoComplete="off"
          className="w-full rounded-lg border border-w-borde bg-w-tarjeta py-2 pl-9 pr-3 text-sm text-w-texto focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento"
        />
      </div>

      {buscando ? (
        <section aria-label="Resultados de la búsqueda">
          {resultados.length === 0
            ? <p role="status" className="text-sm text-w-texto2">Ninguna categoría coincide con «{texto.trim()}».</p>
            : <ul>{resultados.map(i => <li key={i.id}><FilaItem item={i} marcado={i.id === categoriaId} onElegir={() => elegir(i)} detalle={i.padreNombre} /></li>)}</ul>}
        </section>
      ) : (
        <>
          <MasFrecuente items={frecuentes} categoriaId={categoriaId} onElegir={elegir} />
          <section aria-label="Todas las categorías">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-w-texto2">Todas las categorías</h3>
            <ul>
              {grupos.map(({ padre, hijas }) => {
                const abierta = hijas.length > 0 && (abiertaId === padre.id || (abiertaId === null && padreDeMarcada === padre.id));
                return (
                  <li key={padre.id}>
                    {hijas.length === 0 ? (
                      <FilaItem item={padre} marcado={padre.id === categoriaId} onElegir={() => elegir(padre)} />
                    ) : (
                      <button
                        type="button"
                        aria-expanded={abierta}
                        aria-controls={`${base}-${padre.id}`}
                        onClick={() => setAbiertaId(abierta ? '' : padre.id)}
                        className={`${FILA} hover:bg-w-grupo`}
                      >
                        <Circulo item={padre} />
                        <span className="min-w-0 flex-1 break-words text-sm text-w-texto">{padre.nombre}</span>
                        <span className="text-xs text-w-texto2">{hijas.length}</span>
                        {abierta ? <ChevronDown size={16} aria-hidden="true" className="text-w-texto2" /> : <ChevronRight size={16} aria-hidden="true" className="text-w-texto2" />}
                      </button>
                    )}
                    {abierta && (
                      <div id={`${base}-${padre.id}`} className="ml-6 border-l-2 pl-2" style={{ borderColor: padre.color }}>
                        <p className="px-2 pt-1 text-xs font-semibold uppercase tracking-wide text-w-texto2">General</p>
                        <FilaItem item={padre} marcado={padre.id === categoriaId} onElegir={() => elegir(padre)} />
                        <p className="px-2 pt-1 text-xs font-semibold uppercase tracking-wide text-w-texto2">Subcategorías</p>
                        <ul>{hijas.map(h => <li key={h.id}><FilaItem item={h} marcado={h.id === categoriaId} onElegir={() => elegir(h)} /></li>)}</ul>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

export default SelectorCategoriaRapido;
