import { useCallback, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';

type Props = ComponentProps<'select'>;

export default function SelectLegible({ children, onChange, ...props }: Props) {
  const ref = useRef<HTMLSelectElement>(null);
  const [textoCompleto, setTextoCompleto] = useState('');

  const medir = useCallback(() => {
    const campo = ref.current;
    const texto = campo?.selectedOptions[0]?.label ?? '';
    if (!campo || campo.multiple || !texto || !campo.selectedOptions[0]?.value) {
      setTextoCompleto('');
      return;
    }
    const estilo = getComputedStyle(campo);
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) { setTextoCompleto(texto); return; }
    ctx.font = `${estilo.fontWeight} ${estilo.fontSize} ${estilo.fontFamily}`;
    const espacio = campo.clientWidth - Math.max(24, parseFloat(estilo.paddingRight) || 0)
      - (parseFloat(estilo.paddingLeft) || 0);
    setTextoCompleto(ctx.measureText(texto).width > espacio ? texto : '');
  }, []);

  useLayoutEffect(medir);
  useLayoutEffect(() => {
    const campo = ref.current;
    if (!campo || typeof ResizeObserver === 'undefined') return;
    const resize = new ResizeObserver(medir);
    resize.observe(campo);
    return () => resize.disconnect();
  }, [medir]);

  return (
    <span className="inline-block min-w-0 max-w-full align-top">
      <select {...props} ref={ref} onChange={event => { onChange?.(event); medir(); }}>
        {children}
      </select>
      {textoCompleto && <span aria-hidden="true" className="mt-0.5 block whitespace-normal break-words text-xs text-text-secondary">{textoCompleto}</span>}
    </span>
  );
}
