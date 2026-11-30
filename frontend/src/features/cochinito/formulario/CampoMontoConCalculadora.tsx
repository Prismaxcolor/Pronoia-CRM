import { useId, useState } from 'react';
import { Calculator } from 'lucide-react';
import Modal from '../../../components/Modal';
import CalculadoraMonto from './CalculadoraMonto';
import { numeroATexto } from './calculadora-logica';
import { leerMonto, problemaDeMonto } from './movimiento-logica';

interface Props {
  /** Texto del campo (acepta coma o punto decimal). */
  valor: string;
  onChange: (texto: string) => void;
  etiqueta: string;
  /** Código visible junto al monto ("USD", "Bs"). */
  moneda: string;
  /** Clases del input y de la etiqueta (las del formulario donde se usa). */
  claseEntrada: string;
  claseEtiqueta: string;
}

/** Texto del campo a lo que entiende la calculadora; '' si no es un número resuelto. */
function textoParaCalculadora(valor: string): string {
  const l = leerMonto(valor.trim().replace(',', '.'));
  return l.estado === 'ok' && l.numero > 0 ? numeroATexto(l.numero) : '';
}

function DialogoCalculadora({ inicial, moneda, titulo, onInsertar, onCancelar }: {
  inicial: string; moneda: string; titulo: string; onInsertar: (texto: string) => void; onCancelar: () => void;
}) {
  const [texto, setTexto] = useState(() => textoParaCalculadora(inicial));
  const [aviso, setAviso] = useState<string | null>(null);
  // Remontar la calculadora al limpiar: con el estado "Error" el texto ya era '' y no se habría refrescado.
  const [version, setVersion] = useState(0);

  const insertar = () => {
    const lectura = leerMonto(texto);
    const problema = problemaDeMonto(lectura);
    if (problema) { setAviso(problema.mensaje); return; }
    if (lectura.estado !== 'ok' || !(lectura.numero > 0)) { setAviso('Escribe una cantidad mayor a 0.'); return; }
    onInsertar(numeroATexto(lectura.numero));
  };
  const BOTON = 'rounded-lg px-4 py-2 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento';

  return (
    <Modal onClose={onCancelar} ariaLabel={titulo} ancho="max-w-sm">
      <div className="space-y-3 p-4">
        <h3 className="text-base font-semibold text-w-texto">{titulo}</h3>
        <CalculadoraMonto key={version} valor={texto} onCambio={v => { setTexto(v); setAviso(null); }} moneda={moneda} />
        {aviso && <p role="alert" className="text-xs text-w-negativo">{aviso}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={() => { setTexto(''); setAviso(null); setVersion(v => v + 1); }} className={`${BOTON} text-w-texto2 hover:bg-w-grupo`}>Limpiar</button>
          <button type="button" onClick={onCancelar} className={`${BOTON} border border-w-borde text-w-texto hover:bg-w-grupo`}>Cancelar</button>
          <button type="button" onClick={insertar} className={`${BOTON} bg-w-acento text-w-sobre-acento`}>Insertar</button>
        </div>
      </div>
    </Modal>
  );
}

/** Campo de monto de la edición con la flecha ▾ de la app (REG-53): abre una calculadora con "Insertar", "Cancelar" y "Limpiar". */
function CampoMontoConCalculadora({ valor, onChange, etiqueta, moneda, claseEntrada, claseEtiqueta }: Props) {
  const id = useId();
  const [abierto, setAbierto] = useState(false);
  return (
    <div>
      <label htmlFor={id} className={claseEtiqueta}>{etiqueta}</label>
      <div className="relative">
        <input id={id} type="text" inputMode="decimal" value={valor} onChange={e => onChange(e.target.value)} className={`${claseEntrada} pr-11`} />
        <button
          type="button"
          onClick={() => setAbierto(true)}
          aria-label={`Abrir la calculadora para ${etiqueta.toLowerCase()}`}
          aria-haspopup="dialog"
          className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-text-muted hover:bg-surface-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
        >
          <Calculator size={16} aria-hidden="true" />
        </button>
      </div>
      {abierto && (
        <DialogoCalculadora
          inicial={valor}
          moneda={moneda}
          titulo={etiqueta}
          onCancelar={() => setAbierto(false)}
          onInsertar={t => { onChange(t); setAbierto(false); }}
        />
      )}
    </div>
  );
}

export default CampoMontoConCalculadora;
